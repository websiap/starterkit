import { addDays, minutesSince, shiftDate, toMinutes, type ShiftTimes } from '@/features/attendance/hours'
import { evaluate, localTime, recordedShift } from '@/features/attendance/server'
import { isId, isIsoDate, type Failure } from '@/features/common/contract'
import { localInputToUtc, type Timezone } from '@/features/common/time'
import { getSettings } from '@/features/attendance/config'
import { shiftOn } from '@/features/shifts/rules'
import { MAX_SHIFT_HOURS, type CorrectionFields, type Deletion, type NewCorrection, type ReportDetail } from './contract'
import { IS_MANUAL, getReport } from './server'

// Runs inside the Db Durable Object. Admin routes only. A correction changes times only: it records no GPS fix and no
// selfie, and every change leaves an audit entry with the old and new times and the admin's reason.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const FUTURE_SLACK_MS = 60_000
const missing: Failure = { error: 'Data absensi tidak ditemukan.', status: 404 }
const taken: Failure = { error: 'Karyawan itu sudah punya absensi pada tanggal tersebut. Ubah baris yang ada.', status: 409 }

/** Wall-clock times to instants, refusing the future, an end before the start, and a stay longer than a day. `names` is what the form calls the two. */
export function resolveTimes(timezone: Timezone, start: string, end: string | null, now: Date, names = { start: 'masuk', end: 'pulang' }): { inAt: Date; outAt: Date | null } | Failure {
  const inAt = localInputToUtc(start, timezone)
  const outAt = end === null ? null : localInputToUtc(end, timezone)
  if (inAt.getTime() > now.getTime() + FUTURE_SLACK_MS) return { error: `Waktu ${names.start} tidak boleh di masa depan.`, status: 422 }
  if (outAt) {
    if (outAt.getTime() <= inAt.getTime()) return { error: `Waktu ${names.end} harus setelah waktu ${names.start}.`, status: 422 }
    if (outAt.getTime() - inAt.getTime() > MAX_SHIFT_HOURS * 3_600_000) return { error: `Selisih waktu ${names.start} dan ${names.end} paling lama ${MAX_SHIFT_HOURS} jam.`, status: 422 }
    if (outAt.getTime() > now.getTime() + FUTURE_SLACK_MS) return { error: `Waktu ${names.end} tidak boleh di masa depan.`, status: 422 }
  }
  return { inAt, outAt }
}

/**
 * The date a check-in at a past local moment belongs to, and the hours the employee worked then. Around a change of shift the
 * neighbouring days have other hours, so each of the three days is asked whether the moment is its own (`shiftDate`); of several
 * the one whose shift starts nearest wins.
 */
function datedShift(sql: SqlStorage, userId: number, local: { date: string; minutes: number }): { date: string; shift: ShiftTimes | null } {
  const distance = ({ date, shift }: { date: string; shift: ShiftTimes | null }) =>
    shift ? Math.abs(minutesSince(date, local.date, local.minutes) - toMinutes(shift.start_time)) : Infinity
  const days = [0, -1, 1].map((offset) => { const date = addDays(local.date, offset); return { date, shift: shiftOn(sql, userId, date) } })
  return days.filter(({ date, shift }) => shiftDate(local.date, local.minutes, shift) === date).sort((a, b) => distance(a) - distance(b))[0] ?? days[0]!
}

/** Adds a row for a day the employee has no attendance on (they forgot, or the phone failed). */
export function createCorrection(storage: Storage, adminId: number, input: NewCorrection, now: Date): ReportDetail | Failure {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM employees WHERE user_id = ?', input.user_id).toArray().length) return { error: 'Karyawan tidak ditemukan.', status: 404 }
  const times = resolveTimes(getSettings(sql).timezone, input.check_in, input.check_out, now)
  if ('error' in times) return times
  const { date, shift } = datedShift(sql, input.user_id, localTime(times.inAt, getSettings(sql).timezone))
  if (sql.exec('SELECT 1 FROM attendance WHERE user_id = ? AND date = ?', input.user_id, date).toArray().length) return taken
  const id = storage.transactionSync(() => {
    const hours = evaluate(sql, input.user_id, shift, date, times.inAt, times.outAt)
    const created = sql.exec<{ id: number }>(`INSERT INTO attendance (user_id, date, check_in_at, late, late_min, early_min, overtime_min, check_out_at, corrected_by, corrected_at, shift_start, shift_end) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      input.user_id, date, times.inAt.toISOString(), hours.late ? 1 : 0, hours.late_min, hours.early_min, hours.overtime_min, times.outAt?.toISOString() ?? null, adminId, now.toISOString(), shift?.start_time ?? null, shift?.end_time ?? null).one().id
    sql.exec('INSERT INTO attendance_audit (attendance_id, admin_id, note, before_in, before_out, after_in, after_out) VALUES (?, ?, ?, NULL, NULL, ?, ?)',
      created, adminId, input.note, times.inAt.toISOString(), times.outAt?.toISOString() ?? null)
    return created
  })
  return getReport(sql, id)
}

/** Changes the check-in and check-out times of an existing row. Lateness and minutes are recomputed with the hours the row was recorded under. */
export function updateCorrection(storage: Storage, adminId: number, id: number, fields: CorrectionFields, now: Date): ReportDetail | Failure {
  const { sql } = storage
  const row = sql.exec<{ user_id: number; date: string; check_in_at: string; check_out_at: string | null }>('SELECT user_id, date, check_in_at, check_out_at FROM attendance WHERE id = ?', id).toArray()[0]
  if (!row) return missing
  const timezone = getSettings(sql).timezone
  const times = resolveTimes(timezone, fields.check_in, fields.check_out, now)
  if ('error' in times) return times
  const inIso = times.inAt.toISOString()
  const outIso = times.outAt?.toISOString() ?? null
  if (inIso === row.check_in_at && outIso === row.check_out_at) return { error: 'Tidak ada perubahan waktu.', status: 422 }
  const shift = recordedShift(sql, id, row.user_id)
  const local = localTime(times.inAt, timezone)
  const before = localTime(new Date(row.check_in_at), timezone)
  const dated = shiftDate(local.date, local.minutes, shift)
  // A check-in that stays on its calendar day and in the same shift keeps the row's date, whatever rule dated it; any other is dated anew.
  const date = local.date === before.date && dated === shiftDate(before.date, before.minutes, shift) ? row.date : dated
  if (date !== row.date && sql.exec('SELECT 1 FROM attendance WHERE user_id = ? AND date = ? AND id <> ?', row.user_id, date, id).toArray().length) return taken
  storage.transactionSync(() => {
    const hours = evaluate(sql, row.user_id, shift, date, times.inAt, times.outAt)
    sql.exec('UPDATE attendance SET date = ?, check_in_at = ?, late = ?, late_min = ?, early_min = ?, overtime_min = ?, check_out_at = ?, corrected_by = ?, corrected_at = ?, shift_start = ?, shift_end = ? WHERE id = ?',
      date, inIso, hours.late ? 1 : 0, hours.late_min, hours.early_min, hours.overtime_min, outIso, adminId, now.toISOString(), shift?.start_time ?? null, shift?.end_time ?? null, id)
    // Without a check-out there is no punch left to describe: drop its fix, selfie, and face distance (the old times stay in the audit trail).
    if (outIso === null) sql.exec('UPDATE attendance SET check_out_lat = NULL, check_out_lng = NULL, check_out_photo = NULL, check_out_face = NULL WHERE id = ?', id)
    sql.exec('INSERT INTO attendance_audit (attendance_id, admin_id, note, before_in, before_out, after_in, after_out) VALUES (?, ?, ?, ?, ?, ?, ?)', id, adminId, fields.note, row.check_in_at, row.check_out_at, inIso, outIso)
  })
  return getReport(sql, id)
}

/** Deletes a row an admin added by mistake. What the employee recorded is evidence and stays: only its times can be corrected. */
export function deleteManual(storage: Storage, adminId: number, id: number, note: string): { deleted: true } | Failure {
  const { sql } = storage
  const row = sql.exec<{ manual: number }>(`SELECT ${IS_MANUAL} AS manual FROM attendance WHERE id = ?`, id).toArray()[0]
  if (!row) return missing
  if (!row.manual) return { error: 'Hanya absensi yang ditambahkan admin yang bisa dihapus. Absensi dari karyawan hanya bisa dikoreksi waktunya.', status: 409 }
  storage.transactionSync(() => {
    sql.exec('INSERT INTO attendance_deletions (user_id, date, check_in_at, check_out_at, admin_id, note) SELECT user_id, date, check_in_at, check_out_at, ?, ? FROM attendance WHERE id = ?', adminId, note, id)
    sql.exec('DELETE FROM attendance WHERE id = ?', id)
  })
  return { deleted: true }
}

/** The newest 100 deleted rows, by the report's own filters `from`, `to`, and `employee`. Malformed values are ignored. */
export function listDeletions(sql: SqlStorage, search: string): Deletion[] {
  const params = new URLSearchParams(search)
  const from = params.get('from'); const to = params.get('to'); const employee = Number(params.get('employee'))
  return sql.exec<Deletion>(`SELECT attendance_deletions.id, attendance_deletions.date, employees.name, attendance_deletions.check_in_at, attendance_deletions.check_out_at, admins.username AS admin, attendance_deletions.note, attendance_deletions.created_at
    FROM attendance_deletions JOIN employees ON employees.user_id = attendance_deletions.user_id LEFT JOIN users admins ON admins.id = attendance_deletions.admin_id
    WHERE attendance_deletions.date BETWEEN ? AND ? AND (? = 0 OR attendance_deletions.user_id = ?) ORDER BY attendance_deletions.id DESC LIMIT 100`,
    isIsoDate(from) ? from : '0000-00-00', isIsoDate(to) ? to : '9999-99-99', isId(employee) ? employee : 0, isId(employee) ? employee : 0).toArray()
}
