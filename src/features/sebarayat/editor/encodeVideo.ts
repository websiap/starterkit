// Deterministic client-side MP4 video encoder using WebCodecs + mp4-muxer,
// with automatic MediaRecorder fallback for browsers without WebCodecs.
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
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

export function supportsWebCodecsMp4(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
}

function concatAudioBuffers(
  buffers: ReadonlyArray<AudioBuffer | null>,
  durationsMs: readonly number[],
  coverMs: number,
  sampleRate = 44100,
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
  if (!supportsWebCodecsMp4()) {
    return encodeWithMediaRecorder(state, audioBuffers, quality, onProgress)
  }

  onProgress?.({ stage: 'preparing', percent: 2 })
  const { w, h } = videoDimensions(state.design.ratio, quality)
  const fps = 30
  const totalMs = totalVideoDurationMs(state.tracks, state.cover)
  const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * fps))
  const coverMs = state.cover.enabled ? Math.round(state.cover.durationSec * 1000) : 0

  const hasAudio = typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined' && audioBuffers.some(Boolean)
  const sampleRate = 44100

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: w, height: h },
    audio: hasAudio ? { codec: 'aac', numberOfChannels: 2, sampleRate } : undefined,
    fastStart: 'in-memory',
  })

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => { throw err },
  })
  videoEncoder.configure({
    codec: 'avc1.420028',
    width: w,
    height: h,
    bitrate: quality === '1080p' ? 5_000_000 : 2_800_000,
    framerate: fps,
  })

  let audioEncoder: AudioEncoder | null = null
  if (hasAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => { throw err },
    })
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      numberOfChannels: 2,
      sampleRate,
      bitrate: 128_000,
    })

    const [left, right] = concatAudioBuffers(
      audioBuffers,
      state.tracks.map((t) => t.durationMs),
      coverMs,
      sampleRate,
    )
    const chunkSamples = 1024
    for (let offset = 0; offset < left.length; offset += chunkSamples) {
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
    audioEncoder.close()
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
  videoEncoder.close()
  muxer.finalize()
  onProgress?.({ stage: 'muxing', percent: 100 })

  const blob = new Blob([target.buffer], { type: 'video/mp4' })
  return { blob, extension: 'mp4', mimeType: 'video/mp4' }
}

async function encodeWithMediaRecorder(
  state: VideoRenderState,
  audioBuffers: ReadonlyArray<AudioBuffer | null>,
  quality: VideoQuality,
  onProgress?: (p: EncodeProgress) => void,
): Promise<EncodeResult> {
  const { w, h } = videoDimensions(state.design.ratio, quality)
  const totalMs = totalVideoDurationMs(state.tracks, state.cover)
  const canvas = document.createElement('canvas')
  const outCanvas = document.createElement('canvas')
  outCanvas.width = w
  outCanvas.height = h
  const outCtx = outCanvas.getContext('2d')!

  const stream = outCanvas.captureStream(30)
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
    ? 'video/webm;codecs=vp9,opus'
    : 'video/webm'

  // Optional audio track via AudioContext
  let audioCtx: AudioContext | null = null
  if (audioBuffers.some(Boolean)) {
    audioCtx = new AudioContext()
    const dest = audioCtx.createMediaStreamDestination()
    const coverSec = state.cover.enabled ? state.cover.durationSec : 0
    let startAt = audioCtx.currentTime + coverSec
    for (let i = 0; i < state.tracks.length; i++) {
      const buf = audioBuffers[i]
      if (buf) {
        const src = audioCtx.createBufferSource()
        src.buffer = buf
        src.connect(dest)
        src.start(startAt)
      }
      startAt += Math.max(0.5, state.tracks[i].durationMs / 1000)
    }
    for (const track of dest.stream.getAudioTracks()) stream.addTrack(track)
  }

  const chunks: BlobPart[] = []
  const recorder = new MediaRecorder(stream, { mimeType })
  recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data) }

  const done = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
  })

  recorder.start(200)
  const startedAt = performance.now()
  await new Promise<void>((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - startedAt
      renderVideoFrame(canvas, state, Math.min(totalMs, elapsed))
      outCtx.drawImage(canvas, 0, 0, w, h)
      onProgress?.({ stage: 'encoding', percent: Math.min(98, Math.round((elapsed / totalMs) * 100)) })
      if (elapsed >= totalMs) {
        recorder.stop()
        audioCtx?.close().catch(() => {})
        resolve()
        return
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })

  const blob = await done
  onProgress?.({ stage: 'muxing', percent: 100 })
  return { blob, extension: 'webm', mimeType }
}
