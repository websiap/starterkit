import { addDays, type ShiftTimes } from '@/features/attendance/hours'
import { DEFAULT_WORK_DAYS, workDaysOn, type WorkRule } from './work-days'

// Runs inside the Db Durable Object. Which days an employee had to work on a date in the past: `work_day_history` keeps the days
// that applied before a change of the shift's days, or of the employee's shift, so an older recap does not find new missing days.
// `shift_hours_history` keeps the hours of a shift the employee left, for attendance an admin adds afterwards.

export function workRuleOf(sql: SqlStorage, userId: number): WorkRule {
  const current = sql.exec<{ days: string | null }>('SELECT shifts.work_days AS days FROM employees LEFT JOIN shifts ON shifts.id = employees.shift_id WHERE employees.user_id = ?', userId).toArray()[0]?.days
  return { current: current ?? DEFAULT_WORK_DAYS, past: sql.exec<{ until: string; days: string }>('SELECT until, work_days AS days FROM work_day_history WHERE user_id = ? ORDER BY until', userId).toArray() }
}

/** Every employee's earlier work days that still applied on `from` or later, by user id. Whoever has none is not in it. */
export function pastWorkDays(sql: SqlStorage, from: string): Map<number, WorkRule['past']> {
  const map = new Map<number, WorkRule['past']>()
  for (const { user_id, until, days } of sql.exec<{ user_id: number; until: string; days: string }>('SELECT user_id, until, work_days AS days FROM work_day_history WHERE until >= ? ORDER BY user_id, until', from)) {
    const past = map.get(user_id)
    if (past) past.push({ until, days }); else map.set(user_id, [{ until, days }])
  }
  return map
}

/** The hours the employee worked on `date`, or null without a shift. Editing a shift's own hours is not remembered: those apply to every date. */
export function shiftOn(sql: SqlStorage, userId: number, date: string): ShiftTimes | null {
  return sql.exec<ShiftTimes>('SELECT start_time, end_time FROM shift_hours_history WHERE user_id = ? AND until >= ? ORDER BY until LIMIT 1', userId, date).toArray()[0]
    ?? sql.exec<ShiftTimes>('SELECT shifts.start_time, shifts.end_time FROM employees JOIN shifts ON shifts.id = employees.shift_id WHERE employees.user_id = ?', userId).toArray()[0] ?? null
}

const INSERT = 'INSERT OR IGNORE INTO work_day_history (user_id, until, work_days, shift_id) VALUES (?, ?, ?, ?)'

/**
 * The employee leaves shift `shiftId` today: until yesterday its days and hours applied. Kept even when the next shift has the same days, so
 * a later change of those (`changeShiftDays`) stops at the day they moved. A second move on the same day finds the row there.
 * Call it before the change is written.
 */
export function leaveShift(sql: SqlStorage, userId: number, shiftId: number, today: string): void {
  const until = addDays(today, -1)
  sql.exec(INSERT, userId, until, workDaysOn(workRuleOf(sql, userId), until), shiftId)
  sql.exec('INSERT OR IGNORE INTO shift_hours_history (user_id, until, start_time, end_time) SELECT ?, ?, start_time, end_time FROM shifts WHERE id = ?', userId, until, shiftId)
}

/**
 * The shift the employee is on works `days` from the date `from`, or from the day they moved to it if that is later; the days before
 * keep what applied then. Call it before the change is written.
 */
export function changeShiftDays(sql: SqlStorage, userId: number, shiftId: number, from: string, days: string): void {
  const moved = sql.exec<{ until: string | null }>('SELECT max(until) AS until FROM work_day_history WHERE user_id = ? AND shift_id <> ?', userId, shiftId).one().until
  const before = addDays(from, -1)
  const until = moved !== null && moved > before ? moved : before
  const applied = workDaysOn(workRuleOf(sql, userId), until)
  sql.exec('DELETE FROM work_day_history WHERE user_id = ? AND until >= ? AND shift_id = ?', userId, until, shiftId)
  if (applied !== days) sql.exec(INSERT, userId, until, applied, shiftId)
}
