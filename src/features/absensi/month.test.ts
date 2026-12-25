import { describe, expect, it } from 'vitest'
import { monthDays, periodAt, periodOf, summarize, weeklyDaysOff } from '@/features/attendance/month'
import { DEFAULT_WORK_DAYS } from '@/features/shifts/work-days'
import type { AttendanceRow, MonthContext } from '@/features/attendance/contract'

const row = (date: string, over: Partial<AttendanceRow> = {}): AttendanceRow => ({
  id: Number(date.slice(8)), date, check_in_at: `${date}T01:00:00.000Z`, check_out_at: `${date}T09:00:00.000Z`, late: false, location_name: 'Kantor',
  check_in_photo: true, check_out_photo: true, report_start: null, report_end: null, late_min: 0, early_min: 0, overtime_min: 0, ...over,
})
// November 2026: the 1st, 8th, 15th, 22nd, and 29th are Sundays.
const context = (over: Partial<MonthContext> = {}): MonthContext => {
  const period = { ...periodOf(over.month ?? '2026-11', 0), ...over }
  return { ...period, current: '2026-11', today: '2026-11-12', since: '2026-11-01', holidays: [], leave: [], waiting: [], days_off: weeklyDaysOff({ current: DEFAULT_WORK_DAYS, past: [] }, period), ...over }
}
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

  it('shows the check-in made this evening for a shift that begins at midnight', () => {
    expect(kinds(monthDays(context({ since: '2026-11-12' }), [row('2026-11-13')]))).toEqual(['13:attendance'])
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

  it('names whichever weekday the shift does not work', () => {
    const entries = monthDays(context({ since: '2026-11-06', today: '2026-11-08', days_off: ['2026-11-06', '2026-11-07'] }), [])
    expect(entries.map((entry) => entry.kind === 'day-off' && entry.name)).toEqual(['Hari Sabtu', 'Hari Jumat']) // Sunday the 8th is today, a work day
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

describe('periodOf and periodAt', () => {
  it('is the calendar month without an end day', () => {
    expect(periodOf('2026-12', 0)).toEqual({ month: '2026-12', from: '2026-12-01', to: '2026-12-31' })
    expect(periodOf('2028-02', 0)).toEqual({ month: '2028-02', from: '2028-02-01', to: '2028-02-29' })
    expect(periodAt('2026-12-31', 0).month).toBe('2026-12')
  })

  it('ends on the end day, and is named after the month it ends in', () => {
    expect(periodOf('2026-12', 24)).toEqual({ month: '2026-12', from: '2026-11-25', to: '2026-12-24' })
    expect(periodAt('2026-12-24', 24)).toEqual(periodOf('2026-12', 24))
    expect(periodAt('2026-12-25', 24)).toEqual({ month: '2027-01', from: '2026-12-25', to: '2027-01-24' })
    // The day after the 28th is 1 March, or 29 February in a leap year.
    expect(periodOf('2027-03', 28).from).toBe('2027-03-01')
    expect(periodOf('2028-03', 28).from).toBe('2028-02-29')
  })

  it('puts every day in exactly one period, whatever the end day', () => {
    for (let endDay = 0; endDay <= 28; endDay++) {
      for (let time = Date.UTC(2027, 11, 1); time < Date.UTC(2028, 3, 1); time += 86_400_000) {
        const date = new Date(time).toISOString().slice(0, 10); const next = new Date(time + 86_400_000).toISOString().slice(0, 10)
        const period = periodAt(date, endDay)
        expect(period.from <= date && date <= period.to, `${date} ${endDay}`).toBe(true)
        if (date === period.to) expect(periodAt(next, endDay).from).toBe(next)
      }
    }
  })

  it('lists the days of a period that spans two months', () => {
    const entries = monthDays(context({ ...periodOf('2026-12', 24), today: '2026-12-30', since: '2026-01-01' }), [row('2026-11-24'), row('2026-11-25'), row('2026-12-24'), row('2026-12-25')])
    expect(entries).toHaveLength(30)
    expect([entries[0], entries.at(-1)].map((entry) => `${entry!.date} ${entry!.kind}`)).toEqual(['2026-12-24 attendance', '2026-11-25 attendance'])
  })
})

describe('summarize', () => {
  it('counts presence, lateness, overtime, leave, and missing days', () => {
    const entries = monthDays(context({ since: '2026-11-09', leave: [{ type: 'special', start_date: '2026-11-12', end_date: '2026-11-12' }] }),
      [row('2026-11-09', { late: true, overtime_min: 30 }), row('2026-11-10', { overtime_min: 45 })])
    expect(summarize(entries)).toEqual({ present: 2, late: 1, overtime_min: 75, leave: 1, missing: 1 })
  })
})
