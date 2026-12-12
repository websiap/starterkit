import { describe, expect, it } from 'vitest'
import { hijriDate, hijriLabel, holidayOn, monthStartProblem, tabularStart } from './lib/hijri'

const d = (year: number, month: number, day: number) => ({ year, month, day })

describe('Hijri date', () => {
  it('starts the tabular calendar on 1 Muharram 1 H = 19 July 622 (proleptic Gregorian)', () => {
    expect(tabularStart(1, 1)).toEqual(d(622, 7, 19))
    expect(hijriDate(d(622, 7, 19))).toEqual({ year: 1, month: 1, day: 1 })
  })

  it('gives the same tabular dates as when checked', () => {
    expect(hijriLabel(hijriDate(d(2026, 12, 12)))).toBe('2 Rajab 1448 H')
    expect(hijriDate(d(2025, 3, 31))).toEqual({ year: 1446, month: 10, day: 1 })
  })

  it('shifts by the global correction', () => {
    expect(hijriDate(d(2026, 12, 12), 1)).toEqual({ year: 1448, month: 7, day: 3 })
    expect(hijriDate(d(2026, 12, 12), -2)).toEqual({ year: 1448, month: 6, day: 29 }) // Jumadil Akhir has 29 days in the table
  })

  it('follows a declared month start for 30 days, then the calculation again', () => {
    // The table begins Ramadhan on 2027-02-08; the declared start is a day later, so 8 February is still Syaban.
    const starts = [{ year: 1448, month: 9, start: '2027-02-09' }]
    expect(hijriDate(d(2027, 2, 7), 0, starts)).toEqual({ year: 1448, month: 8, day: 29 })
    expect(hijriDate(d(2027, 2, 8), 0, starts)).toEqual({ year: 1448, month: 8, day: 30 })
    expect(hijriDate(d(2027, 2, 9), 0, starts)).toEqual({ year: 1448, month: 9, day: 1 })
    expect(hijriDate(d(2027, 3, 10), 0, starts)).toEqual({ year: 1448, month: 9, day: 30 })
    expect(hijriDate(d(2027, 3, 11), 0, starts).month).toBe(10)
  })

  it('counts the month before from its own declared start', () => {
    const starts = [{ year: 1448, month: 8, start: '2027-01-11' }, { year: 1448, month: 9, start: '2027-02-09' }]
    expect(hijriDate(d(2027, 2, 8), 0, starts)).toEqual({ year: 1448, month: 8, day: 29 })
  })

  it('lets the latest declared start win', () => {
    const starts = [{ year: 1448, month: 9, start: '2027-02-09' }, { year: 1448, month: 10, start: '2027-03-10' }]
    expect(hijriDate(d(2027, 3, 10), 0, starts)).toEqual({ year: 1448, month: 10, day: 1 })
  })

  it('refuses a declared start far from the estimate or outside the calendar', () => {
    expect(tabularStart(1448, 9)).toEqual(d(2027, 2, 8))
    expect(monthStartProblem({ year: 1448, month: 9, start: '2027-02-11' })).toBeNull()
    expect(monthStartProblem({ year: 1448, month: 9, start: '2027-02-12' })).toMatch(/Terlalu jauh/)
    expect(monthStartProblem({ year: 1448, month: 9, start: '2027-02-04' }, -1)).toMatch(/Terlalu jauh/)
    expect(monthStartProblem({ year: 1448, month: 13, start: '2027-02-08' })).toMatch(/Bulan/)
    expect(monthStartProblem({ year: 448, month: 9, start: '2027-02-08' })).toMatch(/Tahun/)
  })

  it('names the holidays', () => {
    expect(holidayOn({ year: 1448, month: 10, day: 1 })).toBe('Idul Fitri')
    expect(holidayOn({ year: 1448, month: 10, day: 2 })).toBeNull()
  })
})
