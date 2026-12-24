import { describe, expect, it } from 'vitest'
import { operationKeys } from './app/operationKey'
import { csvText } from './app/reports/csv'
import { presetRanges, today } from './app/dates'

describe('operation keys', () => {
  it('keeps the key for a retry, and takes a new one for a changed request or after a success', () => {
    const keys = operationKeys()
    const first = keys.for({ amount: 5000 })
    expect(keys.for({ amount: 5000 })).toBe(first)
    const changed = keys.for({ amount: 6000 })
    expect(changed).not.toBe(first)
    keys.done()
    expect(keys.for({ amount: 6000 })).not.toBe(changed)
  })
})

describe('CSV export', () => {
  it('quotes what needs it and defuses text a spreadsheet would run as a formula', () => {
    const csv = csvText([['=HYPERLINK("x")', '+62812', '@a', -5000, 'Budi, meja 2']])
    expect(csv).toBe(`\uFEFF"'=HYPERLINK(""x"")",'+62812,'@a,-5000,"Budi, meja 2"\r\n`)
  })
})

describe('the outlet\'s days', () => {
  it('counts today and the presets on the outlet\'s calendar, not the device\'s', () => {
    // 23:30 UTC on the last day of November is already December in Jakarta, and still November in Los Angeles.
    const instant = new Date('2026-11-30T23:30:00Z')
    expect(today('Asia/Jakarta', instant)).toBe('2026-12-01')
    expect(today('America/Los_Angeles', instant)).toBe('2026-11-30')
    expect(presetRanges('2026-12-01')).toEqual([
      { label: 'Hari ini', from: '2026-12-01', to: '2026-12-01' },
      { label: 'Kemarin', from: '2026-11-30', to: '2026-11-30' },
      { label: '7 hari', from: '2026-11-25', to: '2026-12-01' },
      { label: 'Bulan ini', from: '2026-12-01', to: '2026-12-01' },
    ])
  })
})
