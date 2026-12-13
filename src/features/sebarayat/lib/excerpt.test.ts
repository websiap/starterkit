import { describe, expect, it } from 'vitest'
import { checkArabicExcerpt, checkTranslationExcerpt, normalizeWordRange } from './excerpt'

describe('excerpt helpers', () => {
  it('normalizes word ranges safely', () => {
    expect(normalizeWordRange(5, 2, 10)).toEqual({ start: 2, end: 5 })
    expect(normalizeWordRange(-3, 50, 6)).toEqual({ start: 0, end: 5 })
    expect(normalizeWordRange(0, 0, 0)).toBeNull()
  })

  it('recognizes waqf marks and verse boundaries in Arabic excerpts', () => {
    const words = [
      { uthmani: 'كُلُّ' },
      { uthmani: 'نَفْسٍ' },
      { uthmani: 'ذَآئِقَةُ' },
      { uthmani: 'ٱلْمَوْتِۗ' }, // waqf mark ۗ
      { uthmani: 'وَإِنَّمَا' },
      { uthmani: 'تُوَفَّوْنَ' },
      { uthmani: '', isEnd: true },
    ]
    // Stopping at waqf mark (index 3) from start (0) -> clean!
    expect(checkArabicExcerpt(words, { start: 0, end: 3 })).toEqual({
      midStart: false,
      midEnd: false,
      warning: null,
    })
    // Starting right after waqf mark (index 4) to end -> clean!
    expect(checkArabicExcerpt(words, { start: 4, end: 6 })).toEqual({
      midStart: false,
      midEnd: false,
      warning: null,
    })
    // Cutting mid-clause (index 1 to 2) -> warning!
    const mid = checkArabicExcerpt(words, { start: 1, end: 2 })
    expect(mid.midStart).toBe(true)
    expect(mid.midEnd).toBe(true)
    expect(mid.warning).toBeTruthy()
  })

  it('checks sentence/clause boundaries in translation excerpts', () => {
    const words = ['Setiap', 'jiwa', 'akan', 'merasakan', 'mati.', 'Sesungguhnya', 'kamu', 'akan', 'diberi', 'balasan.']
    expect(checkTranslationExcerpt(words, { start: 0, end: 4 }).warning).toBeNull()
    expect(checkTranslationExcerpt(words, { start: 5, end: 9 }).warning).toBeNull()
    const mid = checkTranslationExcerpt(words, { start: 1, end: 3 })
    expect(mid.midStart).toBe(true)
    expect(mid.midEnd).toBe(true)
    expect(mid.warning).toBeTruthy()
  })
})
