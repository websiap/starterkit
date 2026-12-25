import { isFailure, isId, isIsoDate, type Failure } from '@/features/common/contract'
import { checkOut, geofence, localTime, locationsOf, profileOf } from '@/features/attendance/server'
import { OPEN_WINDOW_MS, type AttendanceRecord, type Position } from '@/features/attendance/contract'
import { verifyFace } from '@/features/face/server'
import type { ListPage } from '@/features/list/contract'
import { getSettings } from '@/features/attendance/config'
import { resolveTimes } from '@/features/reports/corrections'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { AdminOvertime, OvertimeAudit, OvertimeCorrection, OvertimeDetail, OvertimePhotoKind, OvertimeRecord, OvertimeStart } from './contract'

// Runs inside the Db Durable Object. One session per employee per local date, like the old app.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = Omit<AdminOvertime, 'start_photo' | 'end_photo' | 'corrected'> & { start_photo: number; end_photo: number; corrected: number }

const FROM = 'incidental_work JOIN users ON users.id = incidental_work.user_id LEFT JOIN employees ON employees.user_id = incidental_work.user_id'
const NAME = 'COALESCE(employees.name, users.username)'
// `incidental_work.id AS id` makes the list's tie-break `ORDER BY ..., id` unambiguous across the joined tables.
const COLUMNS = `incidental_work.id AS id, incidental_work.user_id, users.username, ${NAME} AS name, incidental_work.date, incidental_work.instruction, incidental_work.detail,
  incidental_work.start_at, incidental_work.end_at, incidental_work.start_photo IS NOT NULL AS start_photo, incidental_work.end_photo IS NOT NULL AS end_photo,
  EXISTS (SELECT 1 FROM incidental_work_audit WHERE incidental_id = incidental_work.id) AS corrected`
const OVERTIME_LIST: ListSpec = {
  search: `(${NAME} || ' ' || users.username || ' ' || incidental_work.instruction)`,
  sort: { date: 'incidental_work.date', name: `${NAME} COLLATE NOCASE`, start_at: 'incidental_work.start_at', end_at: 'incidental_work.end_at' },
  defaultSort: '-date',
  facets: { punch: { column: '(incidental_work.end_at IS NOT NULL)', values: { open: 0, done: 1 } } },
}

const notEmployee: Failure = { error: 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.', status: 403 }
const noLocation: Failure = { error: 'Anda belum ditugaskan di lokasi kerja. Hubungi admin.', status: 403 }

const toAdmin = (row: Row): AdminOvertime => ({ ...row, start_photo: row.start_photo === 1, end_photo: row.end_photo === 1, corrected: row.corrected === 1 })
const toOwn = (row: Row): OvertimeRecord => { const { user_id, username, name, corrected, ...own } = toAdmin(row); void user_id; void username; void name; void corrected; return own }

/** Filters beyond the shared list parameters: `from` and `to` (local dates), `employee` (user id). Malformed values are ignored. */
function extraFilters(params: URLSearchParams): { where: string; params: SqlStorageValue[] } {
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const from = params.get('from'); const to = params.get('to'); const employee = Number(params.get('employee'))
  if (isIsoDate(from)) { where.push('incidental_work.date >= ?'); values.push(from) }
  if (isIsoDate(to)) { where.push('incidental_work.date <= ?'); values.push(to) }
  if (isId(employee)) { where.push('incidental_work.user_id = ?'); values.push(employee) }
  return { where: where.join(' AND ') || '1 = 1', params: values }
}

function byId(sql: SqlStorage, id: number): OvertimeRecord {
  return toOwn(sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE incidental_work.id = ?`, id).one())
}

/** The open session (started within the open window, not finished), otherwise the one dated today. */
export function currentOvertime(sql: SqlStorage, userId: number, date: string, now: Date): OvertimeRecord | null {
  const since = new Date(now.getTime() - OPEN_WINDOW_MS).toISOString()
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE incidental_work.user_id = ? AND incidental_work.end_at IS NULL AND incidental_work.start_at >= ?
      ORDER BY incidental_work.start_at DESC LIMIT 1`, userId, since).toArray()[0]
    ?? sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE incidental_work.user_id = ? AND incidental_work.date = ?`, userId, date).toArray()[0]
  return row ? toOwn(row) : null
}

export function getTodayOvertime(sql: SqlStorage, userId: number, now: Date): { date: string; record: OvertimeRecord | null } {
  const { date } = localTime(now, getSettings(sql).timezone)
  return { date, record: currentOvertime(sql, userId, date, now) }
}

/** Starts today's session. The place, the selfie, and (when required) the face are checked like a check-in. */
export function startOvertime(sql: SqlStorage, userId: number, position: Position, photoKey: string, input: OvertimeStart, now: Date, face?: unknown): OvertimeRecord | Failure {
  const profile = profileOf(sql, userId)
  if (!profile) return notEmployee
  const locations = locationsOf(sql, profile.id)
  if (!locations.length) return noLocation
  const settings = getSettings(sql)
  const { date } = localTime(now, settings.timezone)
  const existing = currentOvertime(sql, userId, date, now)
  if (existing) return { error: existing.end_at ? 'Anda sudah menyelesaikan lembur insidental hari ini.' : 'Lembur insidental Anda sedang berjalan. Selesaikan terlebih dahulu.', status: 409 }
  const fence = geofence(locations, position)
  if ('error' in fence) return fence
  const verified = settings.require_face ? verifyFace(sql, userId, face) : null
  if (verified && 'error' in verified) return verified
  const id = sql.exec<{ id: number }>(`INSERT INTO incidental_work (user_id, date, instruction, detail, start_at, start_lat, start_lng, start_photo, start_face)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, userId, date, input.instruction, input.detail, now.toISOString(), position.latitude, position.longitude, photoKey, verified?.distance ?? null).one().id
  return byId(sql, id)
}

export function finishOvertime(sql: SqlStorage, userId: number, position: Position, photoKey: string, now: Date, face?: unknown): OvertimeRecord | Failure {
  const profile = profileOf(sql, userId)
  if (!profile) return notEmployee
  const locations = locationsOf(sql, profile.id)
  if (!locations.length) return noLocation
  const settings = getSettings(sql)
  const { date } = localTime(now, settings.timezone)
  const current = currentOvertime(sql, userId, date, now)
  if (!current || !current.start_at) return { error: 'Anda belum memulai lembur insidental.', status: 409 }
  if (current.end_at) return { error: 'Anda sudah menyelesaikan lembur insidental.', status: 409 }
  const fence = geofence(locations, position)
  if ('error' in fence) return fence
  const verified = settings.require_face ? verifyFace(sql, userId, face) : null
  if (verified && 'error' in verified) return verified
  sql.exec('UPDATE incidental_work SET end_at = ?, end_lat = ?, end_lng = ?, end_photo = ?, end_face = ? WHERE id = ?', now.toISOString(), position.latitude, position.longitude, photoKey, verified?.distance ?? null, current.id)
  return byId(sql, current.id)
}

/** Checks out and finishes the running overtime at the same moment, or does neither. `photoKey` and `overtimeKey` are two copies of one selfie. */
export function checkOutWithOvertime(storage: Storage, userId: number, position: Position, photoKey: string, overtimeKey: string, now: Date, face?: unknown): AttendanceRecord | Failure {
  const { sql } = storage
  const running = currentOvertime(sql, userId, localTime(now, getSettings(sql).timezone).date, now)
  if (!running || running.end_at) return { error: 'Tidak ada lembur yang sedang berjalan. Muat ulang halaman, lalu check-out lagi.', status: 409 }
  return storage.transactionSync(() => {
    const record = checkOut(sql, userId, position, photoKey, now, face)
    if (isFailure(record)) return record
    const finished = finishOvertime(sql, userId, position, overtimeKey, now, face)
    if (isFailure(finished)) throw new Error(finished.error) // the same checks just passed; undo the check-out rather than keep half
    return record
  })
}

/** The caller's own sessions, newest first. `search` is the raw query string (q matches the date, e.g. `2026-11`; sort, page, size, punch). */
export function listMyOvertime(sql: SqlStorage, userId: number, search: string): ListPage<OvertimeRecord> {
  const params = new URLSearchParams(search)
  const extra = extraFilters(params)
  const page = listPage<Row>(sql, FROM, COLUMNS, { ...OVERTIME_LIST, search: 'incidental_work.date' }, parseListQuery(params, OVERTIME_LIST),
    { where: `incidental_work.user_id = ? AND ${extra.where}`, params: [userId, ...extra.params] })
  return { items: page.items.map(toOwn), total: page.total }
}

/** Every session with the employee's name (admin routes only). Filters: q, punch, from, to, employee. */
export function listAllOvertime(sql: SqlStorage, search: string): ListPage<AdminOvertime> {
  const params = new URLSearchParams(search)
  const page = listPage<Row>(sql, FROM, COLUMNS, OVERTIME_LIST, parseListQuery(params, OVERTIME_LIST), extraFilters(params))
  return { items: page.items.map(toAdmin), total: page.total }
}

const missing: Failure = { error: 'Data lembur tidak ditemukan.', status: 404 }

/** One session with its corrections, newest first (admin routes only). */
export function getOvertime(sql: SqlStorage, id: number): OvertimeDetail | Failure {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE incidental_work.id = ?`, id).toArray()[0]
  if (!row) return missing
  return { ...toAdmin(row), audit: sql.exec<OvertimeAudit>(`SELECT incidental_work_audit.id, incidental_work_audit.created_at, users.username AS admin, note, before_start, before_end, after_start, after_end
    FROM incidental_work_audit LEFT JOIN users ON users.id = incidental_work_audit.admin_id WHERE incidental_id = ? ORDER BY incidental_work_audit.id DESC`, id).toArray() }
}

/** An admin fills in the end an employee forgot, or changes the times. The old and new times and the reason are kept; fixes and selfies stay. */
export function correctOvertime(storage: Storage, adminId: number, id: number, fields: OvertimeCorrection, now: Date): OvertimeDetail | Failure {
  const { sql } = storage
  const row = sql.exec<{ user_id: number; start_at: string | null; end_at: string | null }>('SELECT user_id, start_at, end_at FROM incidental_work WHERE id = ?', id).toArray()[0]
  if (!row) return missing
  const { timezone } = getSettings(sql)
  const times = resolveTimes(timezone, fields.start, fields.end, now, { start: 'mulai', end: 'selesai' })
  if ('error' in times) return times
  if (row.end_at !== null && !times.outAt) return { error: 'Lembur yang sudah selesai tidak bisa dibuka kembali. Isi waktu selesai.', status: 422 }
  const start = times.inAt.toISOString()
  const end = times.outAt?.toISOString() ?? null
  if (start === row.start_at && end === row.end_at) return { error: 'Tidak ada perubahan waktu.', status: 422 }
  const { date } = localTime(times.inAt, timezone)
  if (sql.exec('SELECT 1 FROM incidental_work WHERE user_id = ? AND date = ? AND id <> ?', row.user_id, date, id).toArray().length) return { error: 'Karyawan itu sudah punya lembur insidental pada tanggal tersebut.', status: 409 }
  storage.transactionSync(() => {
    sql.exec('UPDATE incidental_work SET date = ?, start_at = ?, end_at = ? WHERE id = ?', date, start, end, id)
    sql.exec('INSERT INTO incidental_work_audit (incidental_id, admin_id, note, before_start, before_end, after_start, after_end) VALUES (?, ?, ?, ?, ?, ?, ?)', id, adminId, fields.note, row.start_at, row.end_at, start, end)
  })
  return getOvertime(sql, id)
}

/** R2 key of a stored selfie of a session, or null when the session, the image, or the permission is missing. Owners and admins may read it. */
export function overtimePhotoKey(sql: SqlStorage, viewer: { id: number; admin: boolean }, id: number, kind: OvertimePhotoKind): string | null {
  const row = sql.exec<{ user_id: number; key: string | null }>(`SELECT user_id, ${kind}_photo AS key FROM incidental_work WHERE id = ?`, id).toArray()[0]
  return row && row.key && (viewer.admin || row.user_id === viewer.id) ? row.key : null
}
