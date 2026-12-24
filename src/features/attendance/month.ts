// Pure: turns a month's attendance rows plus its context (holidays, approved leave, start date) into one entry per day,
// for the employee's history page and the admin's monthly recap. Unit tested in absensi/month.test.ts.
import type { LeaveType } from '@/features/leave/contract'
import type { AttendanceRow, MonthContext } from './contract'
import { isDayOff } from './hours'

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

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()

/**
 * Newest first. A day with attendance always shows it, even on leave or a day off. Days after today, and days before `since`, are left
 * out. Today is never called missing, because it is not over (it still shows when it is a day off or on leave). A day off wins over
 * leave, so a Sunday inside a week of leave shows as the Sunday it is.
 */
export function monthDays<Row extends { date: string } = AttendanceRow>(context: MonthContext, rows: Row[]): DayEntry<Row>[] {
  const byDate = new Map(rows.map((row) => [row.date, row]))
  const holidays = new Map(context.holidays.map((holiday) => [holiday.date, holiday.name]))
  const entries: DayEntry<Row>[] = []
  for (let day = daysIn(context.month); day >= 1; day--) {
    const date = `${context.month}-${String(day).padStart(2, '0')}`
    if (date > context.today) continue
    const row = byDate.get(date)
    if (row) { entries.push({ date, kind: 'attendance', row }); continue }
    if (context.since === null || date < context.since) continue
    const holiday = holidays.get(date)
    if (holiday !== undefined || isDayOff(date, false)) { entries.push({ date, kind: 'day-off', name: holiday ?? 'Hari Minggu' }); continue }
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
