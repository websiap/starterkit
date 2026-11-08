import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from '@/features/reports/csv'

describe('csvCell', () => {
  it('leaves plain text and numbers alone', () => {
    expect(csvCell('Alice Wijaya')).toBe('Alice Wijaya')
    expect(csvCell(75)).toBe('75')
    expect(csvCell(null)).toBe('')
    expect(csvCell('')).toBe('')
  })

  it('quotes commas, quotes, and line breaks (RFC 4180)', () => {
    expect(csvCell('Jl. A, No. 5')).toBe('"Jl. A, No. 5"')
    expect(csvCell('dia bilang "ya"')).toBe('"dia bilang ""ya"""')
    expect(csvCell('baris 1\nbaris 2')).toBe('"baris 1\nbaris 2"')
    expect(csvCell('a\r\nb')).toBe('"a\r\nb"')
  })

  it('defuses text a spreadsheet would run as a formula', () => {
    for (const formula of ['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tcmd', '\rcmd', '=HYPERLINK("http://evil","klik")']) {
      expect(csvCell(formula).replace(/^"/, '')).toMatch(/^'[=+\-@\t\r]/)
    }
    expect(csvCell('=A,B')).toBe(`"'=A,B"`)
    expect(csvCell('a=b')).toBe('a=b') // only a leading character matters
    expect(csvCell(-5)).toBe('-5') // a real number is not text
  })
})

describe('toCsv', () => {
  it('joins fields with commas and rows with CRLF, ending with a line break', () => {
    expect(toCsv([['a', 'b'], [1, null], ['x,y', '=1']])).toBe('a,b\r\n1,\r\n"x,y",\'=1\r\n')
  })
})
