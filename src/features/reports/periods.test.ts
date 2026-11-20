import { describe, expect, it } from 'vitest'
import { addMonths, columnsFor, endOfMonth, fiscalYearStart, monthlyPeriods, parseComparison, previousPeriod, sameLastYear } from './periods'

describe('date helpers', () => {
  it('moves by months, clamping to the last day of the month', () => {
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28')
    expect(addMonths('2024-03-31', -1)).toBe('2024-02-29')
    expect(addMonths('2026-01-15', -2)).toBe('2025-11-15')
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28')
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29')
  })

  it('finds the fiscal year start', () => {
    expect(fiscalYearStart('2026-03-31', 1)).toBe('2026-01-01')
    expect(fiscalYearStart('2026-03-31', 7)).toBe('2025-07-01')
    expect(fiscalYearStart('2026-07-01', 7)).toBe('2026-07-01')
    expect(fiscalYearStart('2026-06-30', 7)).toBe('2025-07-01')
  })
})

describe('comparison periods', () => {
  it('shifts whole months back by as many months', () => {
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(previousPeriod({ from: '2026-04-01', to: '2026-06-30' })).toEqual({ from: '2026-01-01', to: '2026-03-31' })
    expect(previousPeriod({ from: '2026-01-01', to: '2026-12-31' })).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(previousPeriod({ from: '2026-01-01', to: '2026-01-31' })).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  })

  it('shifts other periods back by their number of days', () => {
    expect(previousPeriod({ from: '2026-03-10', to: '2026-03-19' })).toEqual({ from: '2026-02-28', to: '2026-03-09' })
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-15' })).toEqual({ from: '2026-02-14', to: '2026-02-28' })
  })

  it('takes the same dates a year earlier', () => {
    expect(sameLastYear({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2025-03-01', to: '2025-03-31' })
    expect(sameLastYear({ from: '2024-02-01', to: '2024-02-29' })).toEqual({ from: '2023-02-01', to: '2023-02-28' })
  })

  it('lists the twelve months of the fiscal year holding the end date', () => {
    const months = monthlyPeriods('2026-03-31', 7)
    expect(months).toHaveLength(12)
    expect(months[0]).toEqual({ from: '2025-07-01', to: '2025-07-31' })
    expect(months[7]).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(months[11]).toEqual({ from: '2026-06-01', to: '2026-06-30' })
    expect(monthlyPeriods('2026-12-31', 1)[0]).toEqual({ from: '2026-01-01', to: '2026-01-31' })
  })

  it('builds the columns of each option', () => {
    const period = { from: '2026-03-01', to: '2026-03-31' }
    expect(columnsFor(period, 'none', 1)).toEqual([period])
    expect(columnsFor(period, 'previous', 1)).toEqual([period, { from: '2026-02-01', to: '2026-02-28' }])
    expect(columnsFor(period, 'last_year', 1)).toEqual([period, { from: '2025-03-01', to: '2025-03-31' }])
    expect(columnsFor(period, 'monthly', 1)).toHaveLength(12)
  })

  it('reads the option from a query value', () => {
    expect(parseComparison('previous')).toBe('previous')
    expect(parseComparison('weekly')).toBe('none')
    expect(parseComparison(null)).toBe('none')
  })
})
