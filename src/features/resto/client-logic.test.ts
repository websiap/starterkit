import { describe, expect, it } from 'vitest'
import { operationKeys } from './app/operationKey'
import { csvText } from './app/reports/csv'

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
