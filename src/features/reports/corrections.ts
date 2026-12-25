import { shiftDate } from '@/features/attendance/hours'
import { evaluate, localTime, profileOf, recordedShift, shiftOf } from '@/features/attendance/server'
import type { Failure } from '@/features/common/contract'
import { localInputToUtc, type Timezone } from '@/features/common/time'
import { getSettings } from '@/features/attendance/config'
import { MAX_SHIFT_HOURS, type CorrectionFields, type NewCorrection, type ReportDetail } from './contract'
import { getReport } from './server'

// Runs inside the Db Durable Object. Admin routes only. A correction changes times only: it records no GPS fix and no
// selfie, and every change leaves an audit entry with the old and new times and the admin's reason.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const FUTURE_SLACK_MS = 60_000
const missing: Failure = { error: 'Data absensi tidak ditemukan.', status: 404 }
const taken: Failure = { error: 'Karyawan itu sudah punya absensi pada tanggal tersebut. Ubah baris yang ada.', status: 409 }

/** Wall-clock times to instants, refusing the future, a check-out before the check-in, and a stay longer than a day. */
function resolveTimes(timezone: Timezone, fields: CorrectionFields, now: Date): { inAt: Date; outAt: Date | null } | Failure {
  const inAt = localInputToUtc(fields.check_in, timezone)
  const outAt = fields.check_out === null ? null : localInputToUtc(fields.check_out, timezone)
  if (inAt.getTime() > now.getTime() + FUTURE_SLACK_MS) return { error: 'Waktu masuk tidak boleh di masa depan.', status: 422 }
  if (outAt) {
    if (outAt.getTime() <= inAt.getTime()) return { error: 'Waktu pulang harus setelah waktu masuk.', status: 422 }
    if (outAt.getTime() - inAt.getTime() > MAX_SHIFT_HOURS * 3_600_000) return { error: `Selisih waktu masuk dan pulang paling lama ${MAX_SHIFT_HOURS} jam.`, status: 422 }
    if (outAt.getTime() > now.getTime() + FUTURE_SLACK_MS) return { error: 'Waktu pulang tidak boleh di masa depan.', status: 422 }
  }
  return { inAt, outAt }
}

/** Adds a row for a day the employee has no attendance on (they forgot, or the phone failed). */
export function createCorrection(storage: Storage, adminId: number, input: NewCorrection, now: Date): ReportDetail | Failure {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM employees WHERE user_id = ?', input.user_id).toArray().length) return { error: 'Karyawan tidak ditemukan.', status: 404 }
  const times = resolveTimes(getSettings(sql).timezone, input, now)
  if ('error' in times) return times
  const shift = shiftOf(profileOf(sql, input.user_id))
  const local = localTime(times.inAt, getSettings(sql).timezone)
  const date = shiftDate(local.date, local.minutes, shift)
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
  const times = resolveTimes(timezone, fields, now)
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
