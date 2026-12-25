import type { Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { leaveTypeLabel, type AdminLeaveRequest, type LeaveInput, type LeaveList, type LeaveRequest, type LeaveStatus, type LeaveType } from './contract'

// Runs inside the Db Durable Object.

type Row = Omit<AdminLeaveRequest, 'has_attachment'> & { has_attachment: number }

const FROM = 'leave_requests JOIN users ON users.id = leave_requests.user_id LEFT JOIN employees ON employees.user_id = leave_requests.user_id'
const NAME = 'COALESCE(employees.name, users.username)'
// `leave_requests.id AS id` makes the list's tie-break `ORDER BY ..., id` unambiguous across the joined tables.
const COLUMNS = `leave_requests.id AS id, leave_requests.user_id, users.username, ${NAME} AS name, leave_requests.type, leave_requests.start_date, leave_requests.end_date,
  leave_requests.reason, leave_requests.status, leave_requests.attachment IS NOT NULL AS has_attachment, leave_requests.created_at, leave_requests.decided_at`
const LEAVE_LIST: ListSpec = {
  search: `(${NAME} || ' ' || users.username)`,
  sort: { created_at: 'leave_requests.created_at', start_date: 'leave_requests.start_date', name: `${NAME} COLLATE NOCASE`, type: 'leave_requests.type', status: 'leave_requests.status' },
  defaultSort: '-created_at',
  facets: {
    status: { column: 'leave_requests.status', values: { pending: 'pending', approved: 'approved', rejected: 'rejected' } },
    type: { column: 'leave_requests.type', values: { annual: 'annual', sick: 'sick', special: 'special' } },
  },
}
const notEmployee: Failure = { error: 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.', status: 403 }
const missing: Failure = { error: 'Pengajuan tidak ditemukan.', status: 404 }

const toAdmin = (row: Row): AdminLeaveRequest => ({ ...row, has_attachment: row.has_attachment === 1 })
const toOwn = (row: Row): LeaveRequest => { const { user_id, username, name, ...own } = toAdmin(row); void user_id; void username; void name; return own }

function getLeave(sql: SqlStorage, id: number): AdminLeaveRequest | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE leave_requests.id = ?`, id).toArray()[0]
  return row ? toAdmin(row) : null
}

/** The caller's own requests. `search` is the raw query string (q, sort, page, size, status, type). */
export function listMyLeave(sql: SqlStorage, userId: number, search: string): LeaveList {
  const page = listPage<Row>(sql, FROM, COLUMNS, LEAVE_LIST, parseListQuery(new URLSearchParams(search), LEAVE_LIST), { where: 'leave_requests.user_id = ?', params: [userId] })
  return { items: page.items.map(toOwn), total: page.total }
}

/** Every request, with the employee's name (admin routes only). */
export function listAllLeave(sql: SqlStorage, search: string): ListPage<AdminLeaveRequest> {
  const page = listPage<Row>(sql, FROM, COLUMNS, LEAVE_LIST, parseListQuery(new URLSearchParams(search), LEAVE_LIST))
  return { items: page.items.map(toAdmin), total: page.total }
}

/** `attachmentKey` is the R2 key of an image already stored by the caller, or null. */
export function createLeave(sql: SqlStorage, userId: number, input: LeaveInput, attachmentKey: string | null): LeaveRequest | Failure {
  if (!sql.exec('SELECT 1 FROM employees WHERE user_id = ?', userId).toArray().length) return notEmployee
  const clash = sql.exec<{ status: LeaveStatus }>(`SELECT status FROM leave_requests WHERE user_id = ? AND status IN ('pending', 'approved') AND start_date <= ? AND end_date >= ? LIMIT 1`,
    userId, input.end_date, input.start_date).toArray()[0]
  if (clash) return { error: `Tanggal itu bertabrakan dengan pengajuan lain yang ${clash.status === 'approved' ? 'sudah disetujui' : 'masih menunggu'}.`, status: 409 }
  const id = sql.exec<{ id: number }>('INSERT INTO leave_requests (user_id, type, start_date, end_date, reason, attachment) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    userId, input.type, input.start_date, input.end_date, input.reason, attachmentKey).one().id
  return toOwn(sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE leave_requests.id = ?`, id).one())
}

/** Only a pending request can be decided. A wrong rejection is fixed by filing again, a wrong approval by `cancelApproval`. */
export function decideLeave(sql: SqlStorage, adminId: number, id: number, status: 'approved' | 'rejected'): AdminLeaveRequest | Failure {
  const current = sql.exec<{ status: LeaveStatus }>('SELECT status FROM leave_requests WHERE id = ?', id).toArray()[0]
  if (!current) return missing
  if (current.status !== 'pending') return { error: 'Pengajuan ini sudah diputuskan.', status: 409 }
  sql.exec(`UPDATE leave_requests SET status = ?, decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, status, adminId, id)
  return getLeave(sql, id)!
}

/**
 * Takes back an approval: the request becomes rejected, which frees its dates for check-in and for a new request. Separate from
 * `decideLeave`, so an admin who clicks "Tolak" on an outdated list does not undo what another admin just approved.
 */
export function cancelApproval(sql: SqlStorage, adminId: number, id: number): AdminLeaveRequest | Failure {
  const current = sql.exec<{ status: LeaveStatus }>('SELECT status FROM leave_requests WHERE id = ?', id).toArray()[0]
  if (!current) return missing
  if (current.status !== 'approved') return { error: 'Hanya izin yang sudah disetujui yang bisa dibatalkan.', status: 409 }
  sql.exec(`UPDATE leave_requests SET status = 'rejected', decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, adminId, id)
  return getLeave(sql, id)!
}

/** The employee takes back their own request while it is pending. The row goes; a trigger queues its attachment for deletion. */
export function withdrawLeave(sql: SqlStorage, userId: number, id: number): { withdrawn: true } | Failure {
  const current = sql.exec<{ status: LeaveStatus }>('SELECT status FROM leave_requests WHERE id = ? AND user_id = ?', id, userId).toArray()[0]
  if (!current) return missing
  if (current.status !== 'pending') return { error: 'Pengajuan ini sudah diputuskan. Hubungi admin untuk mengubahnya.', status: 409 }
  sql.exec('DELETE FROM leave_requests WHERE id = ?', id)
  return { withdrawn: true }
}

/** The approved leave covering a local date, if any. Check-in is refused on such days. */
export function activeLeave(sql: SqlStorage, userId: number, date: string): { type: LeaveType; end_date: string } | null {
  return sql.exec<{ type: LeaveType; end_date: string }>(`SELECT type, end_date FROM leave_requests WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? LIMIT 1`, userId, date, date).toArray()[0] ?? null
}

export const leaveBlockMessage = (leave: { type: LeaveType; end_date: string }) => `Anda sedang ${leaveTypeLabel(leave.type).toLowerCase()} hari ini (sampai ${leave.end_date}). Check-in tidak diperlukan.`

/** R2 key of a request's attachment, or null when the request, the file, or the permission is missing. Owners and admins may read it. */
export function attachmentKey(sql: SqlStorage, viewer: { id: number; admin: boolean }, id: number): string | null {
  const row = sql.exec<{ user_id: number; attachment: string | null }>('SELECT user_id, attachment FROM leave_requests WHERE id = ?', id).toArray()[0]
  return row && row.attachment && (viewer.admin || row.user_id === viewer.id) ? row.attachment : null
}
