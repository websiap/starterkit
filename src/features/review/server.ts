import { OPEN_WINDOW_MS } from '@/features/attendance/contract'
import { getSettings } from '@/features/attendance/config'
import { shiftDate, type ShiftTimes } from '@/features/attendance/hours'
import { closeAttendance, insertAttendance, localTime, profileOf, shiftOf, type PunchFacts } from '@/features/attendance/server'
import type { Failure } from '@/features/common/contract'
import { localInputToUtc } from '@/features/common/time'
import { closeSession, insertSession, unfinishedOvertime } from '@/features/overtime/server'
import { PROBLEM_LIMITS, type ProblemDecision, type ProblemInput, type PunchKind, type RequestDecision, type ReviewList, type ReviewProblem, type ReviewPunch, type ReviewRequest } from './contract'

// Runs inside the Db Durable Object. A request is not attendance: nothing counts it until an admin approves it, and then the
// punch is written by the same functions as an ordinary one, with its original time.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
const LIST_MAX = 100

type Row = {
  id: number; user_id: number; kind: PunchKind; date: string; at: string; latitude: number; longitude: number; location_id: number | null; photo: string | null; face: number | null
  shift_start: string | null; shift_end: string | null; instruction: string; detail: string; opens_id: number | null; attendance_id: number | null; incidental_id: number | null; status: string
}
const REQUEST = 'SELECT id, user_id, kind, date, at, latitude, longitude, location_id, photo, face, shift_start, shift_end, instruction, detail, opens_id, attendance_id, incidental_id, status FROM punch_requests'

const factsOf = (row: Row): PunchFacts => ({ at: new Date(row.at), latitude: row.latitude, longitude: row.longitude, photo: row.photo!, face: row.face })

/** Writes the punch of an approved request (and of the check-out sent after it). Returns the row it became part of, or why it cannot be written any more. */
function record(sql: SqlStorage, request: Row, closing: Row | null): { attendance_id: number | null; incidental_id: number | null } | Failure {
  switch (request.kind) {
    case 'check-in': {
      if (sql.exec('SELECT 1 FROM attendance WHERE user_id = ? AND date = ?', request.user_id, request.date).toArray().length) return { error: 'Karyawan itu sudah punya absensi pada tanggal tersebut. Tolak pengajuan ini, lalu koreksi absensi yang ada bila perlu.', status: 409 }
      const shift: ShiftTimes | null = request.shift_start && request.shift_end ? { start_time: request.shift_start, end_time: request.shift_end } : null
      const id = insertAttendance(sql, { userId: request.user_id, date: request.date, locationId: request.location_id, shift, ...factsOf(request) })
      if (closing) closeAttendance(sql, id, factsOf(closing))
      return { attendance_id: id, incidental_id: null }
    }
    case 'check-out': {
      const row = sql.exec<{ check_in_at: string; check_out_at: string | null }>('SELECT check_in_at, check_out_at FROM attendance WHERE id = ?', request.attendance_id).one()
      if (row.check_out_at) return { error: 'Absensi itu sudah punya waktu pulang. Tolak pengajuan ini, lalu koreksi waktunya bila perlu.', status: 409 }
      if (row.check_in_at >= request.at) return { error: 'Waktu masuk absensi itu sudah dikoreksi menjadi setelah check-out ini. Tolak pengajuan ini.', status: 409 }
      closeAttendance(sql, request.attendance_id!, factsOf(request))
      return { attendance_id: request.attendance_id, incidental_id: null }
    }
    case 'overtime-start': {
      if (sql.exec('SELECT 1 FROM incidental_work WHERE user_id = ? AND date = ?', request.user_id, request.date).toArray().length) return { error: 'Karyawan itu sudah punya lembur insidental pada tanggal tersebut. Tolak pengajuan ini.', status: 409 }
      const id = insertSession(sql, { userId: request.user_id, date: request.date, instruction: request.instruction, detail: request.detail, ...factsOf(request) })
      if (closing) closeSession(sql, id, factsOf(closing))
      return { attendance_id: null, incidental_id: id }
    }
    case 'overtime-finish': {
      const row = sql.exec<{ start_at: string | null; end_at: string | null }>('SELECT start_at, end_at FROM incidental_work WHERE id = ?', request.incidental_id).one()
      if (row.end_at) return { error: 'Lembur itu sudah punya waktu selesai. Tolak pengajuan ini, lalu koreksi waktunya bila perlu.', status: 409 }
      if (row.start_at && row.start_at >= request.at) return { error: 'Waktu mulai lembur itu sudah dikoreksi menjadi setelah waktu selesai ini. Tolak pengajuan ini.', status: 409 }
      closeSession(sql, request.incidental_id!, factsOf(request))
      return { attendance_id: null, incidental_id: request.incidental_id }
    }
  }
}

/** Approves or rejects a waiting punch, once, together with the check-out (or end of overtime) sent after it. */
export function decideRequest(storage: Storage, adminId: number, id: number, decision: RequestDecision, now: Date): { id: number; status: RequestDecision['status'] } | Failure {
  const { sql } = storage
  const request = sql.exec<Row>(`${REQUEST} WHERE id = ?`, id).toArray()[0]
  if (!request) return { error: 'Pengajuan tidak ditemukan.', status: 404 }
  if (request.status !== 'pending') return { error: 'Pengajuan ini sudah diputuskan.', status: 409 }
  if (request.opens_id !== null) return { error: 'Pengajuan ini diputuskan bersama pengajuan masuknya.', status: 409 }
  const closing = sql.exec<Row>(`${REQUEST} WHERE opens_id = ?`, id).toArray()[0] ?? null
  if ((closing?.id ?? null) !== decision.closing_id) return { error: 'Karyawan baru saja mengirim absen berikutnya untuk pengajuan ini. Muat ulang halaman, lalu periksa lagi.', status: 409 }
  return storage.transactionSync(() => {
    if (decision.status === 'approved') {
      const written = record(sql, request, closing)
      if ('error' in written) return written
      // The photos now belong to the row that was written: a photo is deleted with its row, so two rows never share a key.
      sql.exec('UPDATE punch_requests SET attendance_id = ?, incidental_id = ?, photo = NULL WHERE id = ? OR opens_id = ?', written.attendance_id, written.incidental_id, id, id)
    }
    sql.exec('UPDATE punch_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? OR opens_id = ?', decision.status, adminId, now.toISOString(), decision.note, id, id)
    return { id, status: decision.status }
  })
}

type ListRow = Omit<ReviewRequest, 'photo' | 'closing'> & { photo: number; opens_id: number | null }
const LIST = `SELECT punch_requests.id, punch_requests.opens_id, punch_requests.kind, punch_requests.at, punch_requests.latitude, punch_requests.longitude, punch_requests.accuracy, locations.name AS location_name, locations.radius_m,
    punch_requests.distance_m, punch_requests.reason, punch_requests.note, punch_requests.photo IS NOT NULL AS photo, punch_requests.face, punch_requests.user_id, employees.name, users.username, punch_requests.date,
    punch_requests.shift_start, punch_requests.shift_end, punch_requests.instruction, punch_requests.status, admins.username AS decided_by, punch_requests.decided_at, punch_requests.decision_note
  FROM punch_requests JOIN users ON users.id = punch_requests.user_id JOIN employees ON employees.user_id = punch_requests.user_id
    LEFT JOIN locations ON locations.id = punch_requests.location_id LEFT JOIN users admins ON admins.id = punch_requests.decided_by`

function withClosing(sql: SqlStorage, rows: ListRow[]): ReviewRequest[] {
  return rows.map(({ opens_id: _, ...row }) => {
    const closing = row.kind === 'check-in' || row.kind === 'overtime-start' ? sql.exec<ListRow>(`${LIST} WHERE punch_requests.opens_id = ?`, row.id).toArray()[0] : undefined
    const punch = ({ id, kind, at, latitude, longitude, accuracy, location_name, radius_m, distance_m, reason, note, photo, face }: ListRow): ReviewPunch =>
      ({ id, kind, at, latitude, longitude, accuracy, location_name, radius_m, distance_m, reason, note, photo: photo === 1, face })
    return { ...row, photo: row.photo === 1, closing: closing ? punch(closing) : null }
  })
}

/** Everything that waits for an admin, oldest first. */
export function listReview(sql: SqlStorage, now: Date): ReviewList {
  const problems = sql.exec<Omit<ReviewProblem, 'attendance'> & { attendance_id: number | null; check_in_at: string | null; check_out_at: string | null }>(`SELECT problem_reports.id, problem_reports.user_id, employees.name, users.username,
      problem_reports.problem, problem_reports.date, problem_reports.at, problem_reports.note, problem_reports.message, problem_reports.attempts, problem_reports.first_at, problem_reports.last_at, problem_reports.device, problem_reports.created_at,
      attendance.id AS attendance_id, attendance.check_in_at, attendance.check_out_at
    FROM problem_reports JOIN users ON users.id = problem_reports.user_id JOIN employees ON employees.user_id = problem_reports.user_id
      LEFT JOIN attendance ON attendance.user_id = problem_reports.user_id AND attendance.date = problem_reports.date
    WHERE problem_reports.status = 'open' ORDER BY problem_reports.id LIMIT ?`, LIST_MAX).toArray()
    .map(({ attendance_id, check_in_at, check_out_at, ...row }): ReviewProblem => ({ ...row, attendance: attendance_id !== null ? { id: attendance_id, check_in_at: check_in_at!, check_out_at } : null }))
  return {
    requests: withClosing(sql, sql.exec<ListRow>(`${LIST} WHERE punch_requests.status = 'pending' AND punch_requests.opens_id IS NULL ORDER BY punch_requests.id LIMIT ?`, LIST_MAX).toArray()),
    problems,
    overtime: unfinishedOvertime(sql, now),
  }
}

/** The newest 50 decided punches, for looking something up afterwards. */
export const listDecided = (sql: SqlStorage): ReviewRequest[] =>
  withClosing(sql, sql.exec<ListRow>(`${LIST} WHERE punch_requests.status IN ('approved', 'rejected') AND punch_requests.opens_id IS NULL ORDER BY punch_requests.decided_at DESC LIMIT 50`).toArray())

/** How many things wait for an admin. Read on every admin page, so it only touches the waiting rows (partial indexes). */
export const countReview = (sql: SqlStorage, now: Date): number =>
  sql.exec<{ n: number }>("SELECT count(*) AS n FROM punch_requests WHERE status = 'pending' AND opens_id IS NULL").one().n
  + sql.exec<{ n: number }>("SELECT count(*) AS n FROM problem_reports WHERE status = 'open'").one().n
  + unfinishedOvertime(sql, now).length

/** An employee tells the admin that a punch did not work or was forgotten. It is not attendance: the admin corrects from it, or dismisses it. */
export function createProblem(sql: SqlStorage, userId: number, input: ProblemInput, now: Date): { id: number } | Failure {
  const profile = profileOf(sql, userId)
  if (!profile) return { error: 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.', status: 403 }
  const { timezone } = getSettings(sql)
  const at = input.at === null ? now : localInputToUtc(input.at, timezone)
  if (at.getTime() > now.getTime() + 60_000) return { error: 'Waktu yang dilaporkan tidak boleh di masa depan.', status: 422 }
  if (now.getTime() - at.getTime() > PROBLEM_LIMITS.days * 86_400_000) return { error: `Waktu yang dilaporkan paling lama ${PROBLEM_LIMITS.days} hari yang lalu. Hubungi admin langsung.`, status: 422 }
  const local = localTime(at, timezone)
  // A forgotten check-out belongs to the check-in it should have closed.
  const open = input.problem === 'forgot-in' ? undefined : sql.exec<{ date: string }>('SELECT date FROM attendance WHERE user_id = ? AND check_out_at IS NULL AND check_in_at BETWEEN ? AND ? ORDER BY check_in_at DESC LIMIT 1',
    userId, new Date(at.getTime() - 86_400_000).toISOString(), at.toISOString()).toArray()[0]
  const date = open?.date ?? shiftDate(local.date, local.minutes, shiftOf(profile))
  const waiting = sql.exec<{ problem: string; date: string }>("SELECT problem, date FROM problem_reports WHERE user_id = ? AND status = 'open'", userId).toArray()
  if (waiting.some((row) => row.problem === input.problem && row.date === date)) return { error: 'Laporan itu sudah dikirim dan menunggu admin.', status: 409 }
  if (waiting.length >= PROBLEM_LIMITS.open) return { error: `Anda punya ${waiting.length} laporan yang belum ditangani. Hubungi admin langsung.`, status: 409 }
  return { id: sql.exec<{ id: number }>('INSERT INTO problem_reports (user_id, problem, date, at, note, message, attempts, first_at, last_at, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    userId, input.problem, date, at.toISOString(), input.note, input.message, input.attempts, input.first_at, input.last_at, input.device, now.toISOString()).one().id }
}

export function decideProblem(sql: SqlStorage, adminId: number, id: number, decision: ProblemDecision, now: Date): { id: number; status: ProblemDecision['status'] } | Failure {
  const row = sql.exec<{ status: string }>('SELECT status FROM problem_reports WHERE id = ?', id).toArray()[0]
  if (!row) return { error: 'Laporan tidak ditemukan.', status: 404 }
  if (row.status !== 'open') return { error: 'Laporan ini sudah ditangani.', status: 409 }
  sql.exec('UPDATE problem_reports SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', decision.status, adminId, now.toISOString(), decision.note, id)
  return { id, status: decision.status }
}

/** R2 key of the selfie of a request that was not approved (an approved one has moved to its attendance row). Owners and admins may read it. */
export function requestPhotoKey(sql: SqlStorage, viewer: { id: number; admin: boolean }, id: number): string | null {
  const row = sql.exec<{ user_id: number; photo: string | null }>('SELECT user_id, photo FROM punch_requests WHERE id = ?', id).toArray()[0]
  return row && (viewer.admin || row.user_id === viewer.id) ? row.photo : null
}

/** Since when (OPEN_WINDOW_MS) an employee has a waiting check-in, by user, for the dashboard: the ones still open, or dated `from` to `to`. */
export function waitingCheckIns(sql: SqlStorage, from: string, to: string, now: Date): { user_id: number; date: string; open: boolean }[] {
  const since = new Date(now.getTime() - OPEN_WINDOW_MS).toISOString()
  return sql.exec<{ user_id: number; date: string; at: string; closed: number }>(`SELECT user_id, date, at, EXISTS (SELECT 1 FROM punch_requests closing WHERE closing.opens_id = punch_requests.id) AS closed
    FROM punch_requests WHERE status = 'pending' AND kind = 'check-in' AND date BETWEEN ? AND ?`, from, to).toArray().map((row) => ({ user_id: row.user_id, date: row.date, open: row.closed === 0 && row.at >= since }))
}
