import { describe, expect, it } from 'vitest'
import { matchCondition, numberToLetter, parseSearchValue, processSpecialValues, rowsToObjects } from './helpers'
import { pageRows, sheetRange } from './sheets'

describe('legacy sheets behavior', () => {
  it('converts column boundaries and quotes sheet titles', () => {
    expect([1, 26, 27, 52, 702, 703].map(numberToLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA'])
    expect(sheetRange("Owner's sales", 'A1')).toBe("'Owner''s sales'!A1")
  })

  it('treats only asterisks as wildcards and preserves case and comparisons', () => {
    const query = parseSearchValue('[A].*')
    expect(matchCondition('[a]. row', query)).toBe(true)
    expect(matchCondition('aX row', query)).toBe(false)
    expect(matchCondition('john', parseSearchValue('J*', true), true)).toBe(false)
    expect(matchCondition('10.5', parseSearchValue('>=10.5'))).toBe(true)
    expect(matchCondition('10.5', parseSearchValue('>10.5'))).toBe(false)
    expect(matchCondition('Ada', parseSearchValue('!ada'))).toBe(false)
  })

  it('casts only opted-in columns, fills missing cells, and paginates without exposing row indices', () => {
    const rows = rowsToObjects(['id', 'alias', 'active', '__proto__'], [['01', '01', 'TRUE', 'value'], ['02', '', 'FALSE'], ['03', 'a']], ['id'])
    expect(rows[0]).toHaveProperty('__proto__', 'value')
    expect(pageRows(rows, new URLSearchParams('offset=1&limit=-1'))).toEqual([expect.objectContaining({ id: 2, alias: null, active: false })])
    expect(pageRows(rows, new URLSearchParams())[0]).toEqual(expect.objectContaining({ id: 1, alias: '01', active: true }))
    expect(pageRows(rows, new URLSearchParams())[0]).not.toHaveProperty('__rowIndex')
    expect(rows[2].active).toBeNull()
  })

  it('increments append batches consecutively, preserves legacy update values, and uses fractional timezones', () => {
    const data = rowsToObjects(['id'], [['-3'], ['-2']])
    const now = Date.UTC(2026, 0, 1, 22, 45)
    const first = { id: 'INCREMENT', date: 'DATETIME', stamp: 'TIMESTAMP' }
    const second = { id: 'INCREMENT', seq: 'INCREMENT' }
    expect(processSpecialValues([first, second], data, 5.5, true, now)).toEqual([
      { id: -1, date: '2026-01-02 04:15:00', stamp: now / 1000 }, { id: 0, seq: 1 },
    ])
    expect(processSpecialValues([first, second], data, 5.5, false, now)[1].id).toBe(-1)
    expect(processSpecialValues([{ id: 10 }, { id: 'INCREMENT' }, { id: 20 }, { id: 'INCREMENT' }], data, 5.5, true, now).map(row => row.id)).toEqual([10, 11, 20, 21])
  })
})
