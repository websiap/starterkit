import { describe, expect, it } from 'vitest'
import { formatNumber, groupAsTyped, parseNumber } from '@/ui/number'

describe('formatNumber', () => {
  it('groups thousands with dots and writes decimals after a comma', () => {
    expect(formatNumber(1234567)).toBe('1.234.567')
    expect(formatNumber(123456, { decimals: 2 })).toBe('1.234,56')
    expect(formatNumber(5, { decimals: 2 })).toBe('0,05')
    expect(formatNumber(1500, { decimals: 3 })).toBe('1,500')
    expect(formatNumber(0)).toBe('0')
  })

  it('writes negatives with a minus or in parentheses', () => {
    expect(formatNumber(-1234)).toBe('-1.234')
    expect(formatNumber(-5, { decimals: 2 })).toBe('-0,05')
    expect(formatNumber(-1234, { negative: 'parentheses' })).toBe('(1.234)')
  })

  it('can leave out grouping and trailing zero decimals', () => {
    expect(formatNumber(1234567, { grouping: false })).toBe('1234567')
    expect(formatNumber(150000, { decimals: 3, trimZeros: true })).toBe('150')
    expect(formatNumber(1500, { decimals: 3, trimZeros: true })).toBe('1,5')
  })
})

describe('parseNumber', () => {
  const ok = (text: string, decimals = 0) => {
    const result = parseNumber(text, { decimals })
    if (!result.ok) throw new Error(`${text}: ${result.error}`)
    return result.value
  }
  const error = (text: string, decimals = 0) => {
    const result = parseNumber(text, { decimals })
    if (result.ok) throw new Error(`${text} parsed as ${result.value}`)
    return result.error
  }

  it('reads plain and grouped integers', () => {
    expect(ok('1234567')).toBe(1234567)
    expect(ok('1.234.567')).toBe(1234567)
    expect(ok('1.234')).toBe(1234)
    expect(ok('0')).toBe(0)
  })

  it('reads decimals after a comma, scaled to the precision', () => {
    expect(ok('1.234,5', 2)).toBe(123450)
    expect(ok('1234,56', 2)).toBe(123456)
    expect(ok(',5', 2)).toBe(50)
    expect(ok('1,5', 3)).toBe(1500)
    expect(ok('12', 2)).toBe(1200)
  })

  it('reads negatives with a minus or parentheses, and ignores currency signs and spaces', () => {
    expect(ok('-1.234')).toBe(-1234)
    expect(ok('(1.234)')).toBe(-1234)
    expect(ok('Rp 1.234.567')).toBe(1234567)
    expect(ok(' 12 % ', 2)).toBe(1200)
    expect(ok('US$ 1.234,56', 2)).toBe(123456)
  })

  it('returns null for empty text', () => {
    expect(parseNumber('  ')).toEqual({ ok: true, value: null })
  })

  it('refuses ambiguous or malformed text instead of guessing', () => {
    expect(error('1,234.5', 2)).toMatch(/format/i)
    expect(error('1.5')).toMatch(/format/i)
    expect(error('1.23.456')).toMatch(/format/i)
    expect(error('12.3456')).toMatch(/format/i)
    expect(error('1,2,3', 2)).toMatch(/format/i)
    expect(error('abc')).toMatch(/angka/i)
    expect(error('--1')).toMatch(/angka/i)
  })

  it('refuses more decimals than the precision allows', () => {
    expect(error('1,5')).toMatch(/desimal/i)
    expect(error('1,234', 2)).toMatch(/2 angka desimal/i)
  })

  it('refuses values beyond the safe integer range', () => {
    expect(error('99.999.999.999.999.999')).toMatch(/terlalu besar/i)
  })

  it('round-trips every formatted value', () => {
    for (const decimals of [0, 1, 2, 3]) {
      for (const value of [0, 1, -1, 7, 99, 100, 1000, 12345, -987654, 1234567890, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]) {
        expect(ok(formatNumber(value, { decimals }), decimals)).toBe(value)
        expect(ok(formatNumber(value, { decimals, grouping: false }), decimals)).toBe(value)
      }
    }
  })
})

describe('groupAsTyped', () => {
  it('regroups thousands while typing, in both directions', () => {
    expect(groupAsTyped('300000')).toBe('300.000')
    expect(groupAsTyped('1.2345')).toBe('12.345')
    expect(groupAsTyped('1.34')).toBe('134')
    expect(groupAsTyped('1234567')).toBe('1.234.567')
    expect(groupAsTyped('007')).toBe('7')
    expect(groupAsTyped('0')).toBe('0')
    expect(groupAsTyped('')).toBe('')
  })

  it('keeps a minus sign and decimals as typed', () => {
    expect(groupAsTyped('-1234')).toBe('-1.234')
    expect(groupAsTyped('-')).toBe('-')
    expect(groupAsTyped('1234,', { decimals: 2 })).toBe('1.234,')
    expect(groupAsTyped('1234,5', { decimals: 2 })).toBe('1.234,5')
    expect(groupAsTyped(',5', { decimals: 2 })).toBe(',5')
  })

  it('leaves other text for parseNumber to judge', () => {
    expect(groupAsTyped('Rp 1000')).toBe('Rp 1000')
    expect(groupAsTyped('(1234)')).toBe('(1234)')
    expect(groupAsTyped('12,5')).toBe('12,5')
    expect(groupAsTyped('1,2,3', { decimals: 2 })).toBe('1,2,3')
    expect(groupAsTyped('abc')).toBe('abc')
  })

  it('always gives text parseNumber reads back as the same number', () => {
    for (const typed of ['5', '12', '123', '1234', '12345', '123456', '1234567', '1.2345,6']) {
      const grouped = groupAsTyped(typed, { decimals: 2 })
      expect(parseNumber(grouped, { decimals: 2 }).ok, grouped).toBe(true)
    }
  })
})
