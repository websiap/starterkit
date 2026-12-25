// Pure: turns a month's attendance rows plus its context (holidays, approved leave, start date) into one entry per day,
// for the employee's history page and the admin's monthly recap. Unit tested in absensi/month.test.ts.
import type { LeaveType } from '@/features/leave/contract'
import { dayOffLabel, isWorkDay, workDaysOn, type WorkRule } from '@/features/shifts/work-days'
import type { AttendanceRow, MonthContext, Period } from './contract'
import { addDays } from './hours'

export type DayEntry<Row = AttendanceRow> = { date: string } & (
  | { kind: 'attendance'; row: Row }
  | { kind: 'day-off'; name: string }
  | { kind: 'leave'; type: LeaveType }
  /** A past work day (not a day off, not on leave) with no attendance row. Not called "absent": an admin may still add a correction. */
  | { kind: 'missing' }
)

export type MonthSummary = { present: number; late: number; overtime_min: number; leave: number; missing: number }

/** The month `offset` months after `month` (`YYYY-MM`). */
export const shiftMonth = (month: string, offset: number) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + offset, 1)).toISOString().slice(0, 7)

const isoDay = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
const partsOf = (month: string) => [Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1] as const

/** The period that closes in `month`: up to and including `endDay`, from the day after it a month earlier. `endDay` 0 is the calendar month. */
export function periodOf(month: string, endDay: number): Period {
  const [year, index] = partsOf(month)
  return endDay === 0
    ? { month, from: isoDay(year, index, 1), to: isoDay(year, index + 1, 0) }
    : { month, from: isoDay(year, index - 1, endDay + 1), to: isoDay(year, index, endDay) }
}

/** The period `date` falls in. */
export const periodAt = (date: string, endDay: number): Period =>
  periodOf(endDay > 0 && Number(date.slice(8)) > endDay ? shiftMonth(date.slice(0, 7), 1) : date.slice(0, 7), endDay)

/** Whether a period is a plain calendar month, whose name says everything. */
export const isCalendarMonth = (period: Period) => period.from === `${period.month}-01`

/** The dates of a period on which the employee's shift does not work (holidays are apart). */
export function weeklyDaysOff(rule: WorkRule, { from, to }: Pick<Period, 'from' | 'to'>): string[] {
  const dates: string[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) if (!isWorkDay(workDaysOn(rule, date), date)) dates.push(date)
  return dates
}

/**
 * Newest first. A day with attendance always shows it, even on leave or a day off. Days after today, and days before `since`, are left
 * out, unless they have attendance (the check-in at 23:50 for tomorrow's 00:00 shift). Today is never called missing, because it is not over (it still shows when it is a day off or on leave). A day off wins over
 * leave, so a Sunday off inside a week of leave shows as the Sunday it is.
 */
export function monthDays<Row extends { date: string } = AttendanceRow>(context: Omit<MonthContext, 'month' | 'current' | 'waiting'>, rows: Row[]): DayEntry<Row>[] {
  const byDate = new Map(rows.map((row) => [row.date, row]))
  const holidays = new Map(context.holidays.map((holiday) => [holiday.date, holiday.name]))
  const daysOff = new Set(context.days_off)
  const entries: DayEntry<Row>[] = []
  for (let date = context.to; date >= context.from; date = addDays(date, -1)) {
    const row = byDate.get(date)
    if (row) { entries.push({ date, kind: 'attendance', row }); continue }
    if (date > context.today) continue
    if (context.since === null || date < context.since) continue
    const holiday = holidays.get(date)
    if (holiday !== undefined || daysOff.has(date)) { entries.push({ date, kind: 'day-off', name: holiday ?? dayOffLabel(date) }); continue }
    const leave = context.leave.find((item) => item.start_date <= date && date <= item.end_date)
    if (leave) entries.push({ date, kind: 'leave', type: leave.type })
    else if (date !== context.today) entries.push({ date, kind: 'missing' })
  }
  return entries
}

export function summarize(entries: DayEntry[]): MonthSummary {
  const summary: MonthSummary = { present: 0, late: 0, overtime_min: 0, leave: 0, missing: 0 }
  for (const entry of entries) {
    if (entry.kind === 'attendance') { summary.present++; if (entry.row.late) summary.late++; summary.overtime_min += entry.row.overtime_min }
    else if (entry.kind === 'leave') summary.leave++
    else if (entry.kind === 'missing') summary.missing++
  }
  return summary
}
