import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fakeFonts } from './fontFake'
import { encodeVideoClientSide, VideoUnsupportedError } from './encodeVideo'
import { defaultVideoCover, renderVideoFrame, type VerseVideoTrack, type VideoRenderState } from './renderVideoFrame'
import type { ImageDesign } from './renderImage'
import { loadQcfPage } from './qcf'
import { chooseVideoPlan } from './videoPlan'
import { withWebmDuration } from './webmDuration'

afterEach(() => { vi.unstubAllGlobals() })

const STORY_720 = { w: 720, h: 1280 }

/** A browser that has only what is named; the encoders record what they were asked. */
function fakeBrowser({ video, audio, recorder }: { video?: string[]; audio?: string[]; recorder?: string[] }) {
  const asked: Array<Record<string, unknown>> = []
  const encoder = (codecs: string[]) => ({
    isConfigSupported: async (config: Record<string, unknown>) => {
      asked.push(config)
      if (config.codec === 'avc1.420028' && codecs.includes('throws')) throw new TypeError('unknown codec')
      return { supported: codecs.includes(`${config.codec}${config.sampleRate ? `@${config.sampleRate}` : ''}`) }
    },
  })
  vi.stubGlobal('VideoEncoder', video && encoder(video))
  vi.stubGlobal('VideoFrame', video && class {})
  vi.stubGlobal('AudioEncoder', audio && encoder(audio))
  vi.stubGlobal('AudioData', audio && class {})
  vi.stubGlobal('AudioContext', class { close = async () => {} })
  vi.stubGlobal('HTMLCanvasElement', class { captureStream() {} })
  vi.stubGlobal('MediaRecorder', recorder && { isTypeSupported: (type: string) => recorder.includes(type) })
  return asked
}

describe('choice of the way to make a video', () => {
  it('takes H.264 with AAC when the browser has both, asked with the real settings', async () => {
    const asked = fakeBrowser({ video: ['avc1.420028'], audio: ['mp4a.40.2@44100'], recorder: ['video/webm'] })
    expect(await chooseVideoPlan(STORY_720, '720p', true)).toEqual({
      kind: 'webcodecs',
      video: { muxerCodec: 'avc', config: { codec: 'avc1.420028', width: 720, height: 1280, bitrate: 2_800_000, framerate: 30 } },
      audio: { muxerCodec: 'aac', config: { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 128_000 } },
    })
    expect(asked).toHaveLength(2)
    await chooseVideoPlan({ w: 1080, h: 1920 }, '1080p', false)
    expect(asked[2]).toMatchObject({ width: 1080, height: 1920, bitrate: 5_000_000 })
  })

  it('takes another H.264 profile, or VP9, when the first choice is refused or throws', async () => {
    fakeBrowser({ video: ['throws', 'avc1.640028'], audio: ['mp4a.40.2@48000'] })
    expect(await chooseVideoPlan(STORY_720, '720p', true)).toMatchObject({
      video: { config: { codec: 'avc1.640028' } }, audio: { config: { sampleRate: 48000 } },
    })
    fakeBrowser({ video: ['vp09.00.40.08'], audio: ['opus@48000'], recorder: ['video/webm'] })
    expect(await chooseVideoPlan(STORY_720, '720p', true)).toMatchObject({
      kind: 'webcodecs', video: { muxerCodec: 'vp9' }, audio: { muxerCodec: 'opus' },
    })
  })

  it('takes Opus without AAC, and records rather than leaving the sound out', async () => {
    fakeBrowser({ video: ['avc1.420028'], audio: ['opus@48000'] })
    expect(await chooseVideoPlan(STORY_720, '720p', true)).toMatchObject({ video: { muxerCodec: 'avc' }, audio: { muxerCodec: 'opus' } })

    const mp4 = 'video/mp4;codecs=avc1.420028,mp4a.40.2'
    fakeBrowser({ video: ['avc1.420028'], recorder: [mp4] })
    expect(await chooseVideoPlan(STORY_720, '720p', true)).toMatchObject({ kind: 'recorder', mimeType: mp4, extension: 'mp4' })
    expect(await chooseVideoPlan(STORY_720, '720p', false)).toMatchObject({ kind: 'webcodecs', audio: null })
  })

  it('records without WebCodecs', async () => {
    fakeBrowser({ recorder: ['video/webm;codecs=vp8,opus', 'video/webm'] })
    expect(await chooseVideoPlan(STORY_720, '1080p', true)).toEqual({
      kind: 'recorder', mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', size: STORY_720, bitrate: 5_000_000,
    })
  })

  it('stops before any work when nothing is possible', async () => {
    for (const browser of [{}, { video: [], audio: [], recorder: [] }]) {
      fakeBrowser(browser)
      expect(await chooseVideoPlan(STORY_720, '720p', true)).toBeNull()
      const progress = vi.fn()
      await expect(encodeVideoClientSide(videoState(), [{} as AudioBuffer], '720p', progress)).rejects.toBeInstanceOf(VideoUnsupportedError)
      expect(progress).not.toHaveBeenCalled()
    }
  })
})

const DESIGN = {
  ratio: 'story', bgPreset: 'none', customBg: '#000000', arabicSize: 60, translationSize: 30, arabicMargin: 80, translationMargin: 80,
  arabicAlign: 'center', translationAlign: 'center', translationFont: 'inter', translationWeight: 400, arabicColor: '#ffffff',
  translationColor: '#ffffff', arabicShadow: 0, verticalPos: 'center', verticalNudge: 0, showTranslation: true, showReference: true,
  showSurahCalligraphy: false, logoMode: 'none', socialHandle: '', socialIcons: [], photoZoom: 100,
} as unknown as ImageDesign

function videoState(changes: Partial<VideoRenderState> = {}): VideoRenderState {
  // Stand-ins, not verses: what is drawn when is all that matters here.
  const track = (a: number): VerseVideoTrack => ({
    verse: { a, p: 1, u: `w${a}a w${a}b w${a}c w${a}d`, t: `t${a}a t${a}b`, w: ['a', 'b', 'c', 'd'].map((x) => [`w${a}${x}`, 1, `w${a}${x}`, 0]) } as unknown as VerseVideoTrack['verse'],
    durationMs: 4000,
    phrases: [{ startWord: 0, endWord: 1 }, { startWord: 2, endWord: 3 }],
    transSegments: [{ startWord: 0, endWord: 0 }, { startWord: 1, endWord: 1 }],
    wordTimings: [0, 1, 2, 3].map((i) => ({ startMs: i * 1000, endMs: (i + 1) * 1000 })) as VerseVideoTrack['wordTimings'],
  })
  return {
    surah: 1, surahName: 'S', surahArabic: 'S', from: 1, to: 2, tracks: [track(1), track(2)],
    sourceCredit: 'credit', siteTitle: 'site', design: DESIGN, bgImage: null, bgVideo: null, logoImage: null,
    textMode: 'per_verse', wordByWord: true, wordGlow: true, perPhraseTranslation: true, movingBg: false,
    cover: defaultVideoCover(), ...changes,
  }
}

/** The opacity each text is drawn with, by text; a text that is not drawn is missing. */
function drawnAt(state: VideoRenderState, timeMs: number): Record<string, number> {
  const drawn: Record<string, number> = {}
  const saved: number[] = []
  const values: Record<string, unknown> = {
    globalAlpha: 1,
    save: () => { saved.push(values.globalAlpha as number) },
    restore: () => { values.globalAlpha = saved.pop() ?? 1 },
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string) => { for (const word of text.split(' ')) drawn[word] = values.globalAlpha as number },
  }
  const gradient = { addColorStop: () => {} }
  const ctx = new Proxy(values, { get: (target, key) => target[key as string] ?? (() => gradient) })
  renderVideoFrame({ width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement, state, timeMs)
  return drawn
}

describe('the first frame of a video', () => {
  beforeAll(async () => {
    fakeFonts()
    await loadQcfPage('https://fonts.test', 1)
  })

  it('shows the verse, and the next verse still fades in', () => {
    const state = videoState()
    expect(drawnAt(state, 0)).toMatchObject({ w1a: 1, w1d: 1, t1a: 1 })
    expect(drawnAt(state, 3990).w1a).toBeLessThan(0.1)
    expect(drawnAt(state, 4010).w2a ?? 0).toBeLessThan(0.1)
    expect(drawnAt(state, 5000)).toMatchObject({ w2a: 1 })
  })

  it('shows the first phrase whole, and the next ones still appear word by word', () => {
    const state = videoState({ textMode: 'phrases' })
    expect(drawnAt(state, 0)).toMatchObject({ w1a: 1, w1b: 1, t1a: 1 })
    expect(drawnAt(state, 2500)).toMatchObject({ w1c: 1 })
    expect(drawnAt(state, 2500)).not.toHaveProperty('w1d')
    expect(drawnAt(state, 4000)).not.toHaveProperty('w2a')
  })

  it('is the cover when there is one, and the verse fades in after it', () => {
    const cover = { ...defaultVideoCover(), enabled: true }
    expect(drawnAt(videoState({ cover }), 0)).toMatchObject({ w1a: 1 })
    expect(drawnAt(videoState({ cover }), 1510).w1a ?? 0).toBeLessThan(0.1)
  })
})

describe('length of a recorded WebM', () => {
  const head = [0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
  const info = [0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]
  const cluster = [0x1f, 0x43, 0xb6, 0x75, 0xff, 1, 2, 3]
  const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

  it('is added to the Info element, once, and the rest stays as it is', async () => {
    const once = await withWebmDuration(new Blob([new Uint8Array([...head, ...info, ...cluster])], { type: 'video/webm' }), 8536)
    const bytes = await bytesOf(once)
    expect(once.type).toBe('video/webm')
    expect([...bytes.slice(0, head.length)]).toEqual(head)
    expect([...bytes.slice(-cluster.length)]).toEqual(cluster)
    const at = bytes.length - cluster.length - 11
    expect([...bytes.slice(at, at + 3)]).toEqual([0x44, 0x89, 0x88])
    expect(new DataView(bytes.buffer).getFloat64(at + 3)).toBe(8536)
    expect(await bytesOf(await withWebmDuration(once, 1))).toEqual(bytes)
  })

  it('leaves a file it does not know alone', async () => {
    const other = new Blob([new Uint8Array([1, 2, 3, 4])])
    expect(await withWebmDuration(other, 1000)).toBe(other)
  })
})
