import { describe, expect, it } from 'vitest'
import {
  buildVerseAudioUrl,
  estimateWordTimings,
  parseQuranComSegments,
  resolvePlaybackFrame,
  suggestArabicPhrases,
  suggestTranslationSegments,
} from './phrases'

describe('video phrase & timing helpers', () => {
  it('formats EveryAyah audio URLs with zero-padded surah and ayah', () => {
    expect(buildVerseAudioUrl('https://everyayah.com/data/Alafasy_128kbps/', 3, 185)).toBe(
      'https://everyayah.com/data/Alafasy_128kbps/003185.mp3',
    )
    expect(buildVerseAudioUrl('https://cdn.example/audio', 114, 1)).toBe(
      'https://cdn.example/audio/114001.mp3',
    )
  })

  it('splits Arabic words at waqf marks and keeps verse-end medallion attached', () => {
    const words = [
      { uthmani: 'كُلُّ' },
      { uthmani: 'نَفْسٍ' },
      { uthmani: 'ذَآئِقَةُ' },
      { uthmani: 'ٱلْمَوْتِۗ' },
      { uthmani: 'وَإِنَّمَا' },
      { uthmani: 'تُوَفَّوْنَ' },
      { uthmani: 'أُجُورَكُمْ' },
      { uthmani: '', isEnd: true },
    ]
    const phrases = suggestArabicPhrases(words, 4)
    expect(phrases).toEqual([
      { startWord: 0, endWord: 3 },
      { startWord: 4, endWord: 7 },
    ])

    // 4 spoken words + 1 verse-end medallion must stay ONE phrase when maxWords = 4 (e.g. Taha 20:27)
    const taha27 = [
      { uthmani: 'وَٱحْلُلْ' },
      { uthmani: 'عُقْدَةًۭ' },
      { uthmani: 'مِّن' },
      { uthmani: 'لِّسَانِى' },
      { uthmani: '', isEnd: true },
    ]
    expect(suggestArabicPhrases(taha27, 4)).toEqual([{ startWord: 0, endWord: 4 }])
  })

  it('balances translation segments across phrase count', () => {
    const words = ['Setiap', 'jiwa', 'akan', 'merasakan', 'mati.', 'Dan', 'hanya', 'pada', 'hari', 'kiamat.']
    const segs = suggestTranslationSegments(words, 2)
    expect(segs).toHaveLength(2)
    expect(segs[0].startWord).toBe(0)
    expect(segs[0].endWord).toBe(4) // snaps to "mati."
    expect(segs[1]).toEqual({ startWord: 5, endWord: 9 })
  })

  it('estimates word timings spanning full duration and parses Quran.com segments', () => {
    const words = [{ uthmani: 'قُلْ' }, { uthmani: 'هُوَ' }, { uthmani: 'ٱللَّهُ' }, { uthmani: '', isEnd: true }]
    const est = estimateWordTimings(words, 4000)
    expect(est).toHaveLength(4)
    expect(est[0].startMs).toBe(0)
    expect(est[3].endMs).toBe(4000)

    const parsed = parseQuranComSegments(
      [[0, 1, 80, 900], [1, 2, 900, 1700], [2, 3, 1700, 3200]],
      words,
      4000,
    )
    expect(parsed[0]).toEqual({ startMs: 80, endMs: 900 })
    expect(parsed[2]).toEqual({ startMs: 1700, endMs: 3200 })
    // End medallion inherits final spoken word's startMs so they appear together
    expect(parsed[3].startMs).toBe(1700)
    expect(parsed[3].endMs).toBe(4000)
  })

  it('resolves cover and verse timestamps accurately', () => {
    expect(resolvePlaybackFrame(500, 1500, [4000, 3000])).toEqual({
      phase: 'cover',
      coverProgress: 500 / 1500,
    })
    expect(resolvePlaybackFrame(2500, 1500, [4000, 3000])).toEqual({
      phase: 'verse',
      verseIndex: 0,
      localMs: 1000,
      verseProgress: 0.25,
    })
    expect(resolvePlaybackFrame(6500, 1500, [4000, 3000])).toEqual({
      phase: 'verse',
      verseIndex: 1,
      localMs: 1000,
      verseProgress: 1000 / 3000,
    })
  })
})
