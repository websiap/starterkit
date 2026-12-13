import { describe, expect, it } from 'vitest'
import {
  ayahCountOf,
  buildQueryString,
  clampRange,
  formatReferenceLabel,
  parseQueryReference,
  parseReference,
  SURAH_COUNTS,
} from './reference'

describe('reference parser', () => {
  it('has all 114 surahs totaling 6236 verses', () => {
    expect(SURAH_COUNTS).toHaveLength(114)
    expect(SURAH_COUNTS.reduce((a, b) => a + b, 0)).toBe(6236)
    expect(ayahCountOf(1)).toBe(7)
    expect(ayahCountOf(2)).toBe(286)
    expect(ayahCountOf(114)).toBe(6)
  })

  it('parses single verse and range references', () => {
    expect(parseReference('2:255')).toEqual({ surah: 2, from: 255, to: 255 })
    expect(parseReference('94:5-6')).toEqual({ surah: 94, from: 5, to: 6 })
    expect(parseReference(' 3 : 185 – 186 ')).toEqual({ surah: 3, from: 185, to: 186 })
    expect(parseReference('invalid')).toBeNull()
    expect(parseReference('')).toBeNull()
  })

  it('clamps out-of-range surah, ayah, and max 10 verses', () => {
    expect(parseReference('999:1')).toEqual({ surah: 114, from: 1, to: 1, clamped: 'surah' })
    expect(parseReference('1:99')).toEqual({ surah: 1, from: 7, to: 7, clamped: 'ayah' })
    expect(parseReference('2:1-25')).toEqual({ surah: 2, from: 1, to: 10, clamped: 'max' })
    expect(clampRange(94, 6, 3)).toEqual({ surah: 94, from: 6, to: 6, clamped: 'ayah' })
  })

  it('round-trips URL query parameters and formats labels', () => {
    const qs = buildQueryString({ surah: 94, from: 5, to: 6 })
    expect(qs).toBe('?s=94&a=5-6')
    expect(parseQueryReference(qs)).toEqual({ surah: 94, from: 5, to: 6 })
    expect(parseQueryReference('?s=3&a=185')).toEqual({ surah: 3, from: 185, to: 185 })
    expect(parseQueryReference('')).toEqual({ surah: 3, from: 185, to: 185 })
    expect(formatReferenceLabel('Al-Insyirah', 94, 5, 6)).toBe('QS. Al-Insyirah 94: 5–6')
    expect(formatReferenceLabel('Ali Imran', 3, 185, 185)).toBe('QS. Ali Imran 3: 185')
  })
})
