import { describe, expect, it } from 'vitest'
import { formatInvoice, INVOICE_FORMATS, localDate, periodKey } from './invoice'

const day = { year: 2026, month: 12, day: 12 }

describe('invoice numbers', () => {
  it('formats every Berdu format with the prefix', () => {
    const shown = Object.fromEntries(INVOICE_FORMATS.map((format) => [format, formatInvoice(format, 'TB-', day, 7)]))
    expect(shown).toEqual({
      YYMMDD000001: 'TB-261212000007',
      YYMMDD0001: 'TB-2612120007',
      YYMM0001: 'TB-26120007',
      MMDD0001: 'TB-12120007',
      YY0001: 'TB-260007',
      MM0001: 'TB-120007',
      '0001': 'TB-0007',
      '1': 'TB-7',
    })
  })

  it('lets the counter grow past its padding instead of wrapping', () => {
    expect(formatInvoice('YYMMDD0001', '', day, 12345)).toBe('26121212345')
  })

  it('resets daily, monthly, yearly, or never, keeping the year in every key', () => {
    expect(periodKey('YYMMDD000001', day)).toBe('d2026-12-12')
    expect(periodKey('MMDD0001', day)).toBe('d2026-12-12')
    expect(periodKey('YYMM0001', day)).toBe('m2026-12')
    expect(periodKey('MM0001', day)).toBe('m2026-12')
    expect(periodKey('YY0001', day)).toBe('y2026')
    expect(periodKey('0001', day)).toBe('all')
    expect(periodKey('1', day)).toBe('all')
  })

  it('takes the date in the store’s time zone', () => {
    const lateUtc = Date.UTC(2026, 11, 12, 18, 30) // 01:30 on the 13th in Jakarta, 03:30 in Jayapura
    expect(localDate(lateUtc, 'Asia/Jakarta')).toEqual({ year: 2026, month: 12, day: 13 })
    expect(localDate(lateUtc, 'UTC')).toEqual({ year: 2026, month: 12, day: 12 })
    expect(localDate(Date.UTC(2026, 11, 31, 16, 0), 'Asia/Makassar')).toEqual({ year: 2027, month: 1, day: 1 })
  })
})
