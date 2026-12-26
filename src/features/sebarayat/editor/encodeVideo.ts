// Deterministic client-side MP4 video encoder using WebCodecs + mp4-muxer,
// with automatic MediaRecorder fallback for browsers that cannot encode what the video needs with WebCodecs.
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { chooseVideoPlan, VIDEO_FPS, type VideoPlan } from './videoPlan'
import { withWebmDuration } from './webmDuration'
import {
  renderVideoFrame,
  totalVideoDurationMs,
  videoDimensions,
  type VideoQuality,
  type VideoRenderState,
} from './renderVideoFrame'

export type EncodeProgress = {
  stage: 'preparing' | 'encoding' | 'muxing'
  percent: number
}

export type EncodeResult = {
  blob: Blob
  extension: 'mp4' | 'webm'
  mimeType: string
}

/** This browser has no way to make the video; thrown before any work starts. */
export class VideoUnsupportedError extends Error {
  constructor() {
    super('This browser cannot encode the video')
    this.name = 'VideoUnsupportedError'
  }
}

function concatAudioBuffers(
  buffers: ReadonlyArray<AudioBuffer | null>,
  durationsMs: readonly number[],
  coverMs: number,
  sampleRate: number,
): Float32Array[] {
  const totalMs = coverMs + durationsMs.reduce((a, b) => a + Math.max(500, b), 0)
  const totalSamples = Math.max(1, Math.ceil((totalMs / 1000) * sampleRate))
  const left = new Float32Array(totalSamples)
  const right = new Float32Array(totalSamples)

  let offsetSamples = Math.floor((coverMs / 1000) * sampleRate)
  for (let i = 0; i < durationsMs.length; i++) {
    const buf = buffers[i]
    const slotSamples = Math.floor((Math.max(500, durationsMs[i]) / 1000) * sampleRate)
    if (buf) {
      const ch0 = buf.getChannelData(0)
      const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0
      const ratio = buf.sampleRate / sampleRate
      const copyCount = Math.min(slotSamples, Math.floor(ch0.length / ratio), totalSamples - offsetSamples)
      for (let s = 0; s < copyCount; s++) {
        const srcIdx = Math.min(ch0.length - 1, Math.floor(s * ratio))
        left[offsetSamples + s] = ch0[srcIdx]
        right[offsetSamples + s] = ch1[srcIdx]
      }
    }
    offsetSamples += slotSamples
  }
  return [left, right]
}

async function seekVideo(video: HTMLVideoElement, seconds: number): Promise<void> {
  if (!video.duration || !Number.isFinite(video.duration)) return
  const target = seconds % video.duration
  if (Math.abs(video.currentTime - target) < 0.015) return
  await new Promise<void>((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done, { once: true })
    video.currentTime = target
    setTimeout(done, 250)
  })
}

export async function encodeVideoClientSide(
  state: VideoRenderState,
  audioBuffers: ReadonlyArray<AudioBuffer | null>,
  quality: VideoQuality,
  onProgress?: (p: EncodeProgress) => void,
): Promise<EncodeResult> {
  const hasAudio = audioBuffers.some(Boolean)
  // Made before the first await: Safari starts an AudioContext only while it still sees the person's click.
  const audioCtx = hasAudio && typeof AudioContext !== 'undefined' ? new AudioContext() : null
  try {
    const plan = await chooseVideoPlan(videoDimensions(state.design.ratio, quality), quality, hasAudio)
    if (!plan) throw new VideoUnsupportedError()
    return plan.kind === 'webcodecs'
      ? await encodeWithWebCodecs(plan, state, audioBuffers, onProgress)
      : await encodeWithMediaRecorder(plan, state, audioBuffers, audioCtx, onProgress)
  } finally {
    audioCtx?.close().catch(() => {})
  }
}

async function encodeWithWebCodecs(
  plan: Extract<VideoPlan, { kind: 'webcodecs' }>,
  state: VideoRenderState,
  audioBuffers: ReadonlyArray<AudioBuffer | null>,
  onProgress?: (p: EncodeProgress) => void,
): Promise<EncodeResult> {
  onProgress?.({ stage: 'preparing', percent: 2 })
  const { width: w, height: h } = plan.video.config
  const fps = VIDEO_FPS
  const totalMs = totalVideoDurationMs(state.tracks, state.cover)
  const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * fps))
  const coverMs = state.cover.enabled ? Math.round(state.cover.durationSec * 1000) : 0

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: plan.video.muxerCodec, width: w, height: h },
    audio: plan.audio
      ? { codec: plan.audio.muxerCodec, numberOfChannels: 2, sampleRate: plan.audio.config.sampleRate }
      : undefined,
    fastStart: 'in-memory',
  })

  // An encoder reports a failure to its callback, outside this function: keep it, and stop at the next step.
  let failure: unknown = null
  const onError = (err: unknown) => { failure ??= err }
  const checkFailure = () => { if (failure) throw failure }

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: onError,
  })
  const audioEncoder = plan.audio
    ? new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: onError })
    : null

  try {
    videoEncoder.configure(plan.video.config)

    if (plan.audio && audioEncoder) {
      audioEncoder.configure(plan.audio.config)
      const { sampleRate } = plan.audio.config
      const [left, right] = concatAudioBuffers(
        audioBuffers,
        state.tracks.map((t) => t.durationMs),
        coverMs,
        sampleRate,
      )
      const chunkSamples = 1024
      for (let offset = 0; offset < left.length; offset += chunkSamples) {
        checkFailure()
        const len = Math.min(chunkSamples, left.length - offset)
        const planar = new Float32Array(len * 2)
        planar.set(left.subarray(offset, offset + len), 0)
        planar.set(right.subarray(offset, offset + len), len)
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: len,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        })
        audioEncoder.encode(audioData)
        audioData.close()
      }
      await audioEncoder.flush()
      checkFailure()
    }

    // Offscreen base canvas (full design res) + target encoder canvas (720p or 1080p)
    const baseCanvas = document.createElement('canvas')
    const outCanvas = document.createElement('canvas')
    outCanvas.width = w
    outCanvas.height = h
    const outCtx = outCanvas.getContext('2d')!

    for (let i = 0; i < totalFrames; i++) {
      const tMs = (i / fps) * 1000
      if (state.bgVideo) {
        await seekVideo(state.bgVideo, tMs / 1000)
      }
      renderVideoFrame(baseCanvas, state, tMs)
      outCtx.clearRect(0, 0, w, h)
      outCtx.drawImage(baseCanvas, 0, 0, w, h)

      checkFailure()
      const frame = new VideoFrame(outCanvas, {
        timestamp: Math.round((i / fps) * 1_000_000),
        duration: Math.round((1 / fps) * 1_000_000),
      })
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      frame.close()

      if (i % 10 === 0 || i === totalFrames - 1) {
        onProgress?.({ stage: 'encoding', percent: Math.min(95, Math.round(((i + 1) / totalFrames) * 92) + 3) })
        // Yield to browser UI thread
        await new Promise((r) => setTimeout(r, 0))
      }
    }

    onProgress?.({ stage: 'muxing', percent: 97 })
    await videoEncoder.flush()
    checkFailure()
    muxer.finalize()
  } finally {
    // An encoder that failed has closed itself.
    if (videoEncoder.state !== 'closed') videoEncoder.close()
    if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close()
  }
  onProgress?.({ stage: 'muxing', percent: 100 })

  const blob = new Blob([target.buffer], { type: 'video/mp4' })
  return { blob, extension: 'mp4', mimeType: 'video/mp4' }
}

/** Records the canvas and the recitation while they play, so it takes as long as the video itself. */
async function encodeWithMediaRecorder(
  plan: Extract<VideoPlan, { kind: 'recorder' }>,
  state: VideoRenderState,
  audioBuffers: ReadonlyArray<AudioBuffer | null>,
  audioCtx: AudioContext | null,
  onProgress?: (p: EncodeProgress) => void,
): Promise<EncodeResult> {
  onProgress?.({ stage: 'preparing', percent: 2 })
  const { extension } = plan
  const { w, h } = plan.size
  const totalMs = totalVideoDurationMs(state.tracks, state.cover)
  const canvas = document.createElement('canvas')
  const outCanvas = document.createElement('canvas')
  outCanvas.width = w
  outCanvas.height = h
  const outCtx = outCanvas.getContext('2d')!
  const draw = (tMs: number) => {
    renderVideoFrame(canvas, state, tMs)
    outCtx.clearRect(0, 0, w, h)
    outCtx.drawImage(canvas, 0, 0, w, h)
  }
  draw(0)

  const stream = outCanvas.captureStream(VIDEO_FPS)
  const audioOut = audioCtx?.createMediaStreamDestination()
  for (const track of audioOut?.stream.getAudioTracks() ?? []) stream.addTrack(track)
  if (audioCtx) {
    // A browser that blocks sound here leaves resume() waiting for ever.
    await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 3000))])
    if (audioCtx.state !== 'running') throw new Error('The browser did not start the audio')
  }

  const recorder = new MediaRecorder(stream, { mimeType: plan.mimeType, videoBitsPerSecond: plan.bitrate })
  const chunks: BlobPart[] = []
  let raf = 0
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  try {
    const recordedMs = await new Promise<number>((resolve, reject) => {
      let startedAt = 0
      let stoppedAt = 0
      const tick = () => {
        const elapsed = Math.min(totalMs, performance.now() - startedAt)
        draw(elapsed)
        onProgress?.({ stage: 'encoding', percent: Math.min(98, Math.round((elapsed / totalMs) * 100)) })
        raf = requestAnimationFrame(tick)
      }
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }
      recorder.onerror = (e) => reject((e as Event & { error?: unknown }).error ?? new Error('MediaRecorder failed'))
      recorder.onstop = () => resolve((stoppedAt || performance.now()) - startedAt)
      // Not in onstart: Chrome fires it only once the canvas has changed, which the loop below does.
      recorder.start(200)
      startedAt = performance.now()
      if (audioCtx && audioOut) playTracks(audioCtx, audioOut, state, audioBuffers)
      if (state.bgVideo) {
        state.bgVideo.currentTime = 0
        state.bgVideo.play().catch(() => {})
      }
      raf = requestAnimationFrame(tick)
      // A timer, not the frame loop: that one stands still while the tab is hidden.
      stopTimer = setTimeout(() => {
        stoppedAt = performance.now()
        recorder.stop()
      }, totalMs)
    })
    if (chunks.length === 0) throw new Error('MediaRecorder gave no data')

    // Without the codecs: a share sheet may refuse a file type that carries them.
    const mimeType = `video/${extension}`
    const recorded = new Blob(chunks, { type: mimeType })
    const blob = extension === 'webm' ? await withWebmDuration(recorded, recordedMs) : recorded
    onProgress?.({ stage: 'muxing', percent: 100 })
    return { blob, extension, mimeType }
  } finally {
    cancelAnimationFrame(raf)
    clearTimeout(stopTimer)
    state.bgVideo?.pause()
    for (const track of stream.getTracks()) track.stop()
  }
}

function playTracks(
  audioCtx: AudioContext,
  output: AudioNode,
  state: VideoRenderState,
  audioBuffers: ReadonlyArray<AudioBuffer | null>,
): void {
  let startAt = audioCtx.currentTime + (state.cover.enabled ? state.cover.durationSec : 0)
  for (let i = 0; i < state.tracks.length; i++) {
    const buf = audioBuffers[i]
    if (buf) {
      const src = audioCtx.createBufferSource()
      src.buffer = buf
      src.connect(output)
      src.start(startAt)
    }
    startAt += Math.max(0.5, state.tracks[i].durationMs / 1000)
  }
}
