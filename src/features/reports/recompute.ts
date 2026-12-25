import { formatMinutes } from '@/features/attendance/hours'
import { evaluate, localTime } from '@/features/attendance/server'
import { getSettings } from '@/features/attendance/config'
import { periodAt, periodOf } from '@/features/attendance/month'
import type { Outcome, RecomputeChange, RecomputePreview } from './contract'

// Runs inside the Db Durable Object. Admin routes only. The minutes of a row are stored when it is written, so a holiday entered
// afterwards, or a shift's work days changed from an earlier date, leaves them wrong. Nothing rewrites them by itself: an admin
// looks at what would change in a period and applies it.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { id: number; user_id: number; name: string; date: string; check_in_at: string; check_out_at: string | null; late: number; late_min: number; early_min: number; overtime_min: number; shift_start: string | null; shift_end: string | null }

/** `requested` is the month the period closes in, as in the recap (default: the period running today). */
export function previewRecompute(sql: SqlStorage, requested: string | undefined, now: Date): RecomputePreview {
  const { timezone, period_end_day: endDay } = getSettings(sql)
  const period = requested === undefined ? periodAt(localTime(now, timezone).date, endDay) : periodOf(requested, endDay)
  const changes: RecomputeChange[] = []
  const rows = sql.exec<Row>(`SELECT attendance.id, attendance.user_id, employees.name, attendance.date, attendance.check_in_at, attendance.check_out_at, attendance.late, attendance.late_min, attendance.early_min, attendance.overtime_min, attendance.shift_start, attendance.shift_end
    FROM attendance JOIN employees ON employees.user_id = attendance.user_id WHERE attendance.date BETWEEN ? AND ? ORDER BY attendance.date, employees.name COLLATE NOCASE`, period.from, period.to).toArray()
  for (const row of rows) {
    // The hours of the row, never today's shift: a row that does not know them (before absensi_0009, or without a shift) keeps its
    // minutes, unless it is a day off now, when the hours do not matter.
    const shift = row.shift_start && row.shift_end ? { start_time: row.shift_start, end_time: row.shift_end } : null
    const { late, late_min, early_min, overtime_min, day_off } = evaluate(sql, row.user_id, shift, row.date, new Date(row.check_in_at), row.check_out_at === null ? null : new Date(row.check_out_at))
    if (!shift && !day_off) continue
    const before: Outcome = { late: row.late === 1, late_min: row.late_min, early_min: row.early_min, overtime_min: row.overtime_min }
    // The same lateness keeps its flag: a tolerance changed since then must not judge an old day again.
    const after: Outcome = { late: late_min === before.late_min && !day_off ? before.late : late, late_min, early_min, overtime_min }
    if (after.late !== before.late || late_min !== before.late_min || early_min !== before.early_min || overtime_min !== before.overtime_min) changes.push({ id: row.id, name: row.name, date: row.date, before, after })
  }
  return { ...period, changes }
}

const describe = (outcome: Outcome) => `${outcome.late ? 'terlambat' : 'tepat waktu'}, telat ${formatMinutes(outcome.late_min)}, pulang cepat ${formatMinutes(outcome.early_min)}, lembur ${formatMinutes(outcome.overtime_min)}`

/** Stores what `previewRecompute` finds now, with an audit entry for each row. The times stay as they are. */
export function applyRecompute(storage: Storage, adminId: number, requested: string | undefined, now: Date): { changed: number } {
  const { sql } = storage
  return storage.transactionSync(() => {
    const { changes } = previewRecompute(sql, requested, now)
    for (const { id, before, after } of changes) {
      sql.exec('UPDATE attendance SET late = ?, late_min = ?, early_min = ?, overtime_min = ? WHERE id = ?', after.late ? 1 : 0, after.late_min, after.early_min, after.overtime_min, id)
      sql.exec(`INSERT INTO attendance_audit (attendance_id, admin_id, note, before_in, before_out, after_in, after_out)
        SELECT id, ?, ?, check_in_at, check_out_at, check_in_at, check_out_at FROM attendance WHERE id = ?`, adminId, `Hitung ulang. Sebelumnya: ${describe(before)}. Sekarang: ${describe(after)}.`, id)
    }
    return { changed: changes.length }
  })
}
