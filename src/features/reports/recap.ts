import { localTime, periodHolidays, startDate } from '@/features/attendance/server'
import { OPEN_WINDOW_MS } from '@/features/attendance/contract'
import { getSettings } from '@/features/attendance/config'
import { monthDays, periodAt, periodOf, weeklyDaysOff } from '@/features/attendance/month'
import type { LeaveType } from '@/features/leave/contract'
import { pastWorkDays } from '@/features/shifts/rules'
import { DEFAULT_WORK_DAYS } from '@/features/shifts/work-days'
import type { MonthRecap, RecapRow } from './contract'
import { toCsv } from './csv'

// Runs inside the Db Durable Object (`monthRecap`); admin routes only. One line per employee for a monthly period, for payroll.

type Punches = { user_id: number; date: string; check_in_at: string; check_out_at: string | null; late: number; late_min: number; early_min: number; overtime_min: number }
type Leave = { user_id: number; type: LeaveType; start_date: string; end_date: string }

function byUser<T extends { user_id: number }>(rows: T[]): Map<number, T[]> {
  const map = new Map<number, T[]>()
  for (const row of rows) { const list = map.get(row.user_id); if (list) list.push(row); else map.set(row.user_id, [row]) }
  return map
}

/**
 * Days are counted by `monthDays`, like the employee's own history page, so both always show the same numbers. Active employees are
 * always listed; an inactive one only with attendance or incidental overtime in the period, and only up to their last day with
 * attendance, because the day they left is not recorded. Without `requested` (the month the
 * period closes in) it is the period running today.
 */
export function monthRecap(sql: SqlStorage, requested: string | undefined, now: Date): MonthRecap {
  const { timezone, period_end_day: endDay } = getSettings(sql)
  const today = localTime(now, timezone).date
  const current = periodAt(today, endDay)
  const period = requested === undefined ? current : periodOf(requested, endDay)
  const { from, to } = period
  const holidays = periodHolidays(sql, period)
  const holidayDates = new Set(holidays.map((holiday) => holiday.date))
  const past = pastWorkDays(sql, from)
  const attendance = byUser(sql.exec<Punches>('SELECT user_id, date, check_in_at, check_out_at, late, late_min, early_min, overtime_min FROM attendance WHERE date BETWEEN ? AND ? ORDER BY date', from, to).toArray())
  const leaves = byUser(sql.exec<Leave>(`SELECT user_id, type, start_date, end_date FROM leave_requests WHERE status = 'approved' AND start_date <= ? AND end_date >= ? ORDER BY start_date`, to, from).toArray())
  const sessions = byUser(sql.exec<{ user_id: number; start_at: string; end_at: string | null }>('SELECT user_id, start_at, end_at FROM incidental_work WHERE date BETWEEN ? AND ? AND start_at IS NOT NULL', from, to).toArray())
  const employees = sql.exec<{ user_id: number; username: string; name: string; position: string; active: number; joined_on: string | null; created_at: string; work_days: string | null; first: string | null }>(
    `SELECT employees.user_id, users.username, employees.name, employees.position, users.active, employees.joined_on, employees.created_at, shifts.work_days,
      (SELECT min(date) FROM attendance WHERE attendance.user_id = employees.user_id) AS first
    FROM employees JOIN users ON users.id = employees.user_id LEFT JOIN shifts ON shifts.id = employees.shift_id ORDER BY employees.name COLLATE NOCASE, employees.id`).toArray()
  const forgottenBefore = new Date(now.getTime() - OPEN_WINDOW_MS).toISOString()

  const rows: RecapRow[] = []
  for (const employee of employees) {
    const punches = attendance.get(employee.user_id) ?? []
    const incidental = sessions.get(employee.user_id) ?? []
    const active = employee.active === 1
    if (!active && !punches.length && !incidental.length) continue
    const row: RecapRow = {
      user_id: employee.user_id, username: employee.username, name: employee.name, position: employee.position, active,
      work_days: 0, present: 0, present_day_off: 0, late: 0, late_min: 0, early_min: 0, no_check_out: 0,
      leave: { annual: 0, sick: 0, special: 0 }, missing: 0, overtime_min: 0,
      incidental_min: incidental.reduce((sum, session) => sum + (session.end_at === null ? 0 : Math.max(0, Math.round((Date.parse(session.end_at) - Date.parse(session.start_at)) / 60_000))), 0),
      incidental_open: incidental.filter((session) => session.end_at === null && session.start_at < forgottenBefore).length,
    }
    const until = active ? today : punches.at(-1)?.date ?? ''
    const daysOff = weeklyDaysOff({ current: employee.work_days ?? DEFAULT_WORK_DAYS, past: past.get(employee.user_id) ?? [] }, period)
    const context = { from, to, days_off: daysOff, today: until, since: startDate(employee, timezone), holidays, leave: leaves.get(employee.user_id) ?? [] }
    for (const day of monthDays(context, punches)) {
      if (day.kind === 'day-off') continue
      const dayOff = holidayDates.has(day.date) || daysOff.includes(day.date)
      if (!dayOff) row.work_days++
      if (day.kind === 'leave') row.leave[day.type]++
      else if (day.kind === 'missing') row.missing++
      else {
        row.present++
        if (dayOff) row.present_day_off++
        if (day.row.late) { row.late++; row.late_min += day.row.late_min }
        row.early_min += day.row.early_min
        row.overtime_min += day.row.overtime_min
        if (day.row.check_out_at === null && day.row.check_in_at < forgottenBefore) row.no_check_out++
      }
    }
    rows.push(row)
  }
  return { ...period, current: current.month, today, rows }
}

/** The recap as CSV, minutes as plain numbers so a spreadsheet can compute with them. */
export const recapCsv = ({ rows }: MonthRecap): string => toCsv([
  ['Username', 'Nama', 'Jabatan', 'Status akun', 'Hari kerja', 'Hadir', 'Hadir di hari libur', 'Terlambat (kali)', 'Terlambat (menit)', 'Pulang cepat (menit)', 'Tanpa check-out',
    'Cuti tahunan (hari)', 'Sakit (hari)', 'Izin khusus (hari)', 'Tanpa catatan (hari)', 'Lembur (menit)', 'Lembur insidental (menit)', 'Lembur insidental belum selesai'],
  ...rows.map((row) => [row.username, row.name, row.position, row.active ? 'Aktif' : 'Nonaktif', row.work_days, row.present, row.present_day_off, row.late, row.late_min, row.early_min, row.no_check_out,
    row.leave.annual, row.leave.sick, row.leave.special, row.missing, row.overtime_min, row.incidental_min, row.incidental_open]),
])
