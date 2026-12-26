// Which way of making a video this browser can really do. That VideoEncoder exists says nothing about its codecs
// (Chromium has it without H.264, Firefox without AAC), so every candidate is asked with the settings it will get.
import type { VideoQuality } from './renderVideoFrame'

export const VIDEO_FPS = 30

export type VideoPlan =
  | {
      kind: 'webcodecs'
      video: { config: VideoEncoderConfig; muxerCodec: 'avc' | 'vp9' }
      audio: { config: AudioEncoderConfig; muxerCodec: 'aac' | 'opus' } | null
    }
  | { kind: 'recorder'; mimeType: string; extension: 'mp4' | 'webm'; size: { w: number; h: number }; bitrate: number }

// Best first: H.264 (Baseline, Main, High) plays everywhere, VP9 only in newer players.
const VIDEO_CODECS = [
  { codec: 'avc1.420028', muxerCodec: 'avc' },
  { codec: 'avc1.4d0028', muxerCodec: 'avc' },
  { codec: 'avc1.640028', muxerCodec: 'avc' },
  { codec: 'vp09.00.40.08', muxerCodec: 'vp9' },
] as const

const AUDIO_CODECS = [
  { codec: 'mp4a.40.2', sampleRate: 44100, muxerCodec: 'aac' },
  { codec: 'mp4a.40.2', sampleRate: 48000, muxerCodec: 'aac' },
  { codec: 'opus', sampleRate: 48000, muxerCodec: 'opus' },
] as const

const RECORDER_TYPES = [
  'video/mp4;codecs=avc1.420028,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]

/** Null when the browser has no way at all. A video with recitation never gets a plan without sound. */
export async function chooseVideoPlan(
  { w, h }: { w: number; h: number },
  quality: VideoQuality,
  hasAudio: boolean,
): Promise<VideoPlan | null> {
  const bitrate = quality === '1080p' ? 5_000_000 : 2_800_000
  const video = await supportedVideo(w, h, bitrate)
  const audio = video && hasAudio ? await supportedAudio() : null
  if (video && (audio || !hasAudio)) return { kind: 'webcodecs', video, audio }

  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined') return null
  if (!('captureStream' in HTMLCanvasElement.prototype)) return null
  if (hasAudio && typeof AudioContext === 'undefined') return null
  const mimeType = RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
  return mimeType
    ? { kind: 'recorder', mimeType, extension: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm', size: { w, h }, bitrate }
    : null
}

async function supportedVideo(width: number, height: number, bitrate: number) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null
  for (const { codec, muxerCodec } of VIDEO_CODECS) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate: VIDEO_FPS }
    if (await isSupported(() => VideoEncoder.isConfigSupported(config))) return { config, muxerCodec }
  }
  return null
}

async function supportedAudio() {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null
  for (const { codec, sampleRate, muxerCodec } of AUDIO_CODECS) {
    const config: AudioEncoderConfig = { codec, sampleRate, numberOfChannels: 2, bitrate: 128_000 }
    if (await isSupported(() => AudioEncoder.isConfigSupported(config))) return { config, muxerCodec }
  }
  return null
}

/** A browser may also reject, or throw, on a codec it does not know. */
async function isSupported(ask: () => Promise<{ supported?: boolean }>): Promise<boolean> {
  try {
    return (await ask()).supported === true
  } catch {
    return false
  }
}
