import { describe, expect, it } from 'vitest'
import { monthDays, summarize } from '@/features/attendance/app/month'
import type { AttendanceRow, MonthContext } from '@/features/attendance/contract'

const row = (date: string, over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  id: Number(date.slice(8)), date, check_in_at: `${date}T01:00:00.000Z`, check_out_at: `${date}T09:00:00.000Z`, late: false, location_name: 'Kantor',
  check_in_photo: true, check_out_photo: true, report_start: null, report_end: null, late_min: 0, early_min: 0, overtime_min: 0, ...over,
})
// November 2026: the 1st, 8th, 15th, 22nd, and 29th are Sundays.
const context = (over: Partial<MonthContext> = {}): MonthContext => ({ month: '2026-11', today: '2026-11-12', since: '2026-11-01', holidays: [], leave: [], ...over })
const kinds = (entries: ReturnType<typeof monthDays>) => entries.map((entry) => `${entry.date.slice(8)}:${entry.kind}`)

describe('monthDays', () => {
  it('lists every past day newest first, and never calls today missing', () => {
    expect(kinds(monthDays(context(), [row('2026-11-11'), row('2026-11-09')]))).toEqual([
      '11:attendance', '10:missing', '09:attendance', '08:day-off', '07:missing', '06:missing', '05:missing', '04:missing', '03:missing', '02:missing', '01:day-off',
    ])
  })

  it('shows today once it has attendance, and never a future day', () => {
    const entries = monthDays(context({ since: '2026-11-11' }), [row('2026-11-12')])
    expect(kinds(entries)).toEqual(['12:attendance', '11:missing'])
  })

  it('names holidays and Sundays, and puts a day off before leave', () => {
    const entries = monthDays(context({ since: '2026-11-07', holidays: [{ date: '2026-11-10', name: 'Hari Pahlawan' }], leave: [{ type: 'sick', start_date: '2026-11-07', end_date: '2026-11-09' }] }), [])
    expect(entries).toEqual([
      { date: '2026-11-11', kind: 'missing' },
      { date: '2026-11-10', kind: 'day-off', name: 'Hari Pahlawan' },
      { date: '2026-11-09', kind: 'leave', type: 'sick' },
      { date: '2026-11-08', kind: 'day-off', name: 'Hari Minggu' },
      { date: '2026-11-07', kind: 'leave', type: 'sick' },
    ])
  })

  it('shows today when it is on leave or a day off', () => {
    expect(kinds(monthDays(context({ since: '2026-11-12', leave: [{ type: 'sick', start_date: '2026-11-12', end_date: '2026-11-13' }] }), []))).toEqual(['12:leave'])
    expect(kinds(monthDays(context({ since: '2026-11-12', holidays: [{ date: '2026-11-12', name: 'Libur' }] }), []))).toEqual(['12:day-off'])
  })

  it('keeps attendance on a leave day or a day off', () => {
    const entries = monthDays(context({ since: '2026-11-08', today: '2026-11-09', leave: [{ type: 'annual', start_date: '2026-11-09', end_date: '2026-11-09' }] }), [row('2026-11-08'), row('2026-11-09')])
    expect(kinds(entries)).toEqual(['09:attendance', '08:attendance'])
  })

  it('leaves out days before the start date, and everything without a profile', () => {
    expect(kinds(monthDays(context({ since: '2026-11-11' }), []))).toEqual(['11:missing'])
    expect(monthDays(context({ since: null }), [])).toEqual([])
    // A start date after the month (or a month entirely in the future) gives nothing.
    expect(monthDays(context({ since: '2026-12-01' }), [])).toEqual([])
    expect(monthDays(context({ month: '2026-12' }), [])).toEqual([])
  })

  it('covers the whole of a past month, including a 28-day February', () => {
    const entries = monthDays(context({ month: '2026-02', since: '2026-01-01' }), [])
    expect(entries).toHaveLength(28)
    expect(entries[0]!.date).toBe('2026-02-28')
  })
})

describe('summarize', () => {
  it('counts presence, lateness, overtime, leave, and missing days', () => {
    const entries = monthDays(context({ since: '2026-11-09', leave: [{ type: 'special', start_date: '2026-11-12', end_date: '2026-11-12' }] }),
      [row('2026-11-09', { late: true, overtime_min: 30 }), row('2026-11-10', { overtime_min: 45 })])
    expect(summarize(entries)).toEqual({ present: 2, late: 1, overtime_min: 75, leave: 1, missing: 1 })
  })
})
