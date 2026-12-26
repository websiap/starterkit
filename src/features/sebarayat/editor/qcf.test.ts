import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VerseData } from '../lib/reference'
import { fakeFonts } from './fontFake'
import { FONT_TIMEOUT_MS, loadVerseFonts, qcfFont, versesHaveFonts } from './qcf'
import { renderImageToCanvas, type ImageDesign } from './renderImage'
import { defaultVideoCover, renderVideoFrame, type VideoRenderState } from './renderVideoFrame'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

const BASE = 'https://fonts.test/'
// Stand-ins, not verses. Loaded fonts stay loaded, so each test uses pages of its own.
const verse = (page: number, a = 1) =>
  ({ a, p: page, u: 'u1 u2', t: 't1 t2', w: [['g1', page, 'u1', 0], ['g2', page, 'u2', 0]] }) as unknown as VerseData

describe('fonts of the verses', () => {
  it('are missing while they load, and there once all have loaded', async () => {
    const requests = fakeFonts()
    const verses = [verse(10), verse(11, 2)]
    const loading = loadVerseFonts(BASE, verses)
    expect(versesHaveFonts(verses)).toBe(false)
    expect(await loading).toBe(true)
    expect(versesHaveFonts(verses)).toBe(true)
    expect(await loadVerseFonts(BASE, verses)).toBe(true)
    expect(requests).toEqual([10, 11])
  })

  it('count as failed when one of them fails, and only the missing one is asked for again', async () => {
    const answers: Record<number, 'fails' | 'loads'> = { 21: 'fails' }
    const requests = fakeFonts(answers)
    const verses = [verse(20), verse(21, 2)]
    expect(await loadVerseFonts(BASE, verses)).toBe(false)
    expect(versesHaveFonts(verses)).toBe(false)
    expect(versesHaveFonts([verses[0]])).toBe(true)
    expect(await loadVerseFonts(BASE, verses)).toBe(false)
    answers[21] = 'loads'
    expect(await loadVerseFonts(BASE, verses)).toBe(true)
    expect(versesHaveFonts(verses)).toBe(true)
    expect(requests).toEqual([20, 21, 21, 21])
  })

  it('count as failed when there is no answer in time, and can be tried again', async () => {
    vi.useFakeTimers()
    const answers: Record<number, 'hangs' | 'loads'> = { 30: 'hangs' }
    fakeFonts(answers)
    const loading = loadVerseFonts(BASE, [verse(30)])
    await vi.advanceTimersByTimeAsync(FONT_TIMEOUT_MS)
    expect(await loading).toBe(false)
    answers[30] = 'loads'
    expect(await loadVerseFonts(BASE, [verse(30)])).toBe(true)
  })

  it('are never there for no verse, or for a verse without glyphs', () => {
    expect(versesHaveFonts([])).toBe(false)
    expect(versesHaveFonts([{ ...verse(1), w: [] }])).toBe(false)
  })
})

describe('drawing a verse', () => {
  const design = {
    ratio: 'story', bgPreset: 'none', customBg: '#000', arabicSize: 60, translationSize: 30, arabicMargin: 80, translationMargin: 80,
    arabicAlign: 'center', translationAlign: 'center', translationFont: 'inter', translationWeight: 400, arabicColor: '#fff',
    translationColor: '#fff', arabicShadow: 0, verticalPos: 'center', verticalNudge: 0, showTranslation: true, showReference: true,
    showSurahCalligraphy: true, logoMode: 'none', socialHandle: '', socialIcons: [], photoZoom: 100,
  } as unknown as ImageDesign

  /** What is measured and drawn, each with the font it is done in. */
  function fakeCanvas() {
    const fonts: Record<'measured' | 'drawn', Record<string, string>> = { measured: {}, drawn: {} }
    const values: Record<string, unknown> = {
      font: '',
      measureText: (text: string) => { fonts.measured[text] = values.font as string; return { width: text.length * 10 } },
      fillText: (text: string) => { fonts.drawn[text] = values.font as string },
    }
    const ctx = new Proxy(values, { get: (target, key) => target[key as string] ?? (() => ({ addColorStop: () => {} })) })
    return { canvas: { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement, fonts }
  }

  const common = { surah: 1, surahName: 'S', surahArabic: 'judul', from: 1, to: 2, sourceCredit: 'c', siteTitle: 's', design, bgImage: null, logoImage: null }

  function drawEveryWay(verses: VerseData[]) {
    const ways: Array<[string, (canvas: HTMLCanvasElement) => void]> = [
      ['image', (canvas) => renderImageToCanvas(canvas, { ...common, verses, arabicExcerpt: null, translationExcerpt: null })],
    ]
    const tracks = verses.map((v) => ({
      verse: v, durationMs: 4000, phrases: [{ startWord: 0, endWord: 1 }], transSegments: [{ startWord: 0, endWord: 1 }],
      wordTimings: [{ startMs: 0, endMs: 2000 }, { startMs: 2000, endMs: 4000 }],
    })) as unknown as VideoRenderState['tracks']
    const state: VideoRenderState = {
      ...common, tracks, bgVideo: null, textMode: 'per_verse', wordByWord: true, wordGlow: false, perPhraseTranslation: true, movingBg: false, cover: defaultVideoCover(),
    }
    for (const textMode of ['per_verse', 'highlight', 'phrases'] as const) ways.push([textMode, (canvas) => renderVideoFrame(canvas, { ...state, textMode }, 0)])
    ways.push(['cover', (canvas) => renderVideoFrame(canvas, state, 0, true)])
    return ways
  }

  it('measures and draws every word in the font of its page', async () => {
    fakeFonts()
    const verses = [verse(40), verse(40, 2)]
    await loadVerseFonts(BASE, verses)
    expect(qcfFont(40, 60)).toBe('60px "qcf2-p40", serif')
    for (const [name, draw] of drawEveryWay(verses)) {
      const { canvas, fonts } = fakeCanvas()
      draw(canvas)
      expect(fonts.drawn, name).toMatchObject({ g1: '60px "qcf2-p40", serif', g2: '60px "qcf2-p40", serif' })
      expect(fonts.measured, name).toMatchObject({ g1: '60px "qcf2-p40", serif', g2: '60px "qcf2-p40", serif' })
    }
  })

  it('refuses without that font, and draws no other letters instead', () => {
    for (const [name, draw] of drawEveryWay([verse(41), verse(41, 2)])) {
      const { canvas, fonts } = fakeCanvas()
      expect(() => draw(canvas), name).toThrow('page 41 is not loaded')
      expect(Object.keys(fonts.drawn).filter((text) => /^[gu]\d/.test(text)), name).toEqual([])
    }
  })
})
