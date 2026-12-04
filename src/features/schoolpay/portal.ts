import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { hashPassword, insertAccount, loginValue, validPassword } from '@/features/auth/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { actorOf, allow, today, type Actor } from './access'
import { writeAudit } from './audit'
import { openLines, record } from './cashier'
import {
  asRecord, conflict, invalid, isError, lineIsDue, monthLabel, notFound, parseId, parseTransfer, schoolOrder, text,
  type Guardian, type GuardianChild, type GuardianStudent, type PaymentRequest, type RequestLine, type RequestRow, type RequestStatus, type SchoolpayError,
} from './contract'
import { invoicesOf } from './invoices'
import { balanceOf, ledger } from './savings'
import { studentById } from './students'

// The guardian portal (SPEC 9). The bendahara links member accounts (signing in by phone number) to students. A
// guardian sees each linked student's invoices, receipts and savings, and asks to pay open lines by manual transfer
// with a proof image; staff approve it into a normal transaction (lines checked again, one write) or reject it.
// A student a guardian is not linked to answers like a missing one.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const linked = (sql: SqlStorage, userId: number, studentId: number) =>
  sql.exec('SELECT 1 FROM schoolpay_guardians WHERE user_id = ? AND student_id = ?', userId, studentId).toArray().length > 0

// ---------- Links (bendahara) ----------

export function listGuardians(sql: SqlStorage, userId: number, studentId: number): { items: Guardian[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (!studentById(sql, studentId)) return notFound('Siswa')
  return {
    items: sql.exec<{ id: number; username: string; active: number }>(`SELECT u.id, u.username, u.active FROM schoolpay_guardians g JOIN users u ON u.id = g.user_id
      WHERE g.student_id = ? ORDER BY u.username`, studentId).toArray().map(row => ({ userId: row.id, username: row.username, active: row.active === 1 })),
  }
}

function link(sql: SqlStorage, actor: Actor, studentId: number, memberId: number): { items: Guardian[] } | SchoolpayError {
  const student = studentById(sql, studentId)
  if (!student) return notFound('Siswa')
  const user = sql.exec<{ username: string; role: string }>('SELECT username, role FROM users WHERE id = ?', memberId).toArray()[0]
  if (!user) return notFound('Akun')
  if (user.role !== 'member') return conflict(`${user.username} adalah admin (bendahara), bukan akun wali.`)
  if (sql.exec('SELECT 1 FROM schoolpay_staff WHERE user_id = ?', memberId).toArray().length) return conflict(`${user.username} adalah akun kasir. Buat akun wali tersendiri.`)
  if (linked(sql, memberId, studentId)) return conflict(`${user.username} sudah tertaut ke ${student.name}.`)
  sql.exec('INSERT INTO schoolpay_guardians (user_id, student_id) VALUES (?, ?)', memberId, studentId)
  writeAudit(sql, actor, { action: 'Wali ditautkan', detail: { siswa: `${student.name} (${student.nis})`, akun: user.username } })
  return listGuardians(sql, actor.userId, studentId)
}

/**
 * `{ phone, password }`: a new member account signing in with that number (it must change the password), or, when an
 * account with that number exists already (a sibling's guardian), that account. `{ userId }`: an existing member.
 */
export async function addGuardian(storage: Storage, pepper: string, userId: number, studentId: number, value: unknown): Promise<{ items: Guardian[] } | SchoolpayError> {
  const input = asRecord(value)
  const first = allow(storage.sql, userId, 'bendahara')
  if (isError(first)) return first
  if (input && 'userId' in input) {
    const memberId = parseId(input.userId)
    if (memberId === null) return invalid('Akun tidak valid.')
    return storage.transactionSync(() => link(storage.sql, first, studentId, memberId))
  }
  const username = loginValue(input?.phone)
  if (!username || !/^\d{9,15}$/.test(username)) return invalid('Nomor HP tidak valid, misalnya 0812 3456 7890.', { phone: 'Nomor HP tidak valid.' })
  const existing = storage.sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).toArray()[0]
  if (existing) return storage.transactionSync(() => link(storage.sql, first, studentId, existing.id))
  if (!validPassword(input?.password)) return invalid('Kata sandi awal tidak memenuhi aturan panjang (12–128 karakter).', { password: 'Kata sandi 12–128 karakter.' })
  const hash = await hashPassword(input!.password as string, pepper)
  return storage.transactionSync(() => {
    const actor = allow(storage.sql, userId, 'bendahara')
    if (isError(actor)) return actor
    if (!studentById(storage.sql, studentId)) return notFound('Siswa')
    const account = insertAccount(storage.sql, username, hash, 'member')
    if ('error' in account) return account as SchoolpayError
    return link(storage.sql, actor, studentId, account.user.id)
  })
}

/** Unlinks; the account stays (the users page deletes it), and so do its past requests. */
export function removeGuardian(sql: SqlStorage, userId: number, studentId: number, memberId: number): { items: Guardian[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = sql.exec<{ username: string; name: string; nis: string }>(`SELECT u.username, s.name, s.nis FROM schoolpay_guardians g JOIN users u ON u.id = g.user_id
    JOIN schoolpay_students s ON s.id = g.student_id WHERE g.user_id = ? AND g.student_id = ?`, memberId, studentId).toArray()[0]
  if (!row) return notFound('Tautan wali')
  sql.exec('DELETE FROM schoolpay_guardians WHERE user_id = ? AND student_id = ?', memberId, studentId)
  writeAudit(sql, actor, { action: 'Wali dilepas', detail: { siswa: `${row.name} (${row.nis})`, akun: row.username } })
  return listGuardians(sql, userId, studentId)
}

// ---------- The guardian's view ----------

const pendingLineIds = (sql: SqlStorage, studentId: number) => sql.exec<{ line_id: number }>(`SELECT rl.line_id FROM schoolpay_payment_request_lines rl
  JOIN schoolpay_payment_requests r ON r.id = rl.request_id WHERE r.student_id = ? AND r.status = 'menunggu'`, studentId).toArray().map(row => row.line_id)

/** The portal's first page: each linked student with what is left, savings and pending requests. */
export function guardianChildren(sql: SqlStorage, userId: number): { items: GuardianChild[] } | SchoolpayError {
  const actor = allow(sql, userId, 'wali')
  if (isError(actor)) return actor
  const ids = sql.exec<{ student_id: number }>('SELECT student_id FROM schoolpay_guardians WHERE user_id = ?', userId).toArray().map(row => row.student_id)
  const day = today(sql)
  const items = ids.map(id => studentById(sql, id)).filter(student => student !== null).map((student) => {
    const open = openLines(sql, student.id).filter(line => line.remaining > 0)
    return {
    student,
    due: open.filter(line => lineIsDue(line, day)).reduce((sum, line) => sum + line.remaining, 0),
    remaining: open.reduce((sum, line) => sum + line.remaining, 0),
    savings: balanceOf(sql, student.id),
    pending: sql.exec<{ n: number }>("SELECT count(*) AS n FROM schoolpay_payment_requests WHERE student_id = ? AND status = 'menunggu'", student.id).one().n,
    }
  }).sort((a, b) => a.student.name.localeCompare(b.student.name))
  return { items }
}

/** One linked student: invoices, savings, receipts (public links), and what a transfer needs. */
export function guardianStudent(sql: SqlStorage, userId: number, studentId: number): GuardianStudent | SchoolpayError {
  const actor = allow(sql, userId, 'wali')
  if (isError(actor)) return actor
  const student = studentById(sql, studentId)
  if (!student || !linked(sql, userId, studentId)) return notFound('Siswa')
  const entries = ledger(sql, actor, studentId).filter(entry => !entry.voided).reverse()
  return {
    student,
    invoices: invoicesOf(sql, 'i.student_id = ? AND i.cancelled_at IS NULL', studentId),
    savings: { balance: balanceOf(sql, studentId), entries },
    receipts: sql.exec<{ number: string; token: string; date: string; total: number; method_name: string; voided_at: string | null }>(`SELECT t.number, t.token, t.date, t.total, m.name AS method_name, t.voided_at
      FROM schoolpay_transactions t JOIN schoolpay_methods m ON m.id = t.method_id WHERE t.student_id = ? ORDER BY t.date DESC, t.id DESC`, studentId).toArray()
      .map(row => ({ number: row.number, token: row.token, date: row.date, total: row.total, methodName: row.method_name, voided: row.voided_at !== null })),
    pendingLines: pendingLineIds(sql, studentId),
    methods: sql.exec<{ id: number; name: string }>("SELECT id, name FROM schoolpay_methods WHERE kind = 'transfer' AND active = 1 ORDER BY sort, name").toArray(),
    bankAccounts: getSetting(sql, 'schoolpay.bankAccounts'),
  }
}

// ---------- Requests ----------

type Proof = { key: string; type: string; size: number }

/** A guardian's transfer request: open lines paid in full, a transfer method, the proof already stored in R2. */
export function createRequest(sql: SqlStorage, userId: number, value: unknown, proof: Proof): PaymentRequest | SchoolpayError {
  const actor = allow(sql, userId, 'wali')
  if (isError(actor)) return actor
  const input = parseTransfer(value)
  if (isError(input)) return input
  if (!studentById(sql, input.studentId) || !linked(sql, userId, input.studentId)) return notFound('Siswa')
  const method = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM schoolpay_methods WHERE id = ?', input.methodId).toArray()[0]
  if (!method || method.kind !== 'transfer' || method.active !== 1) return invalid('Pilih rekening tujuan transfer yang tersedia.')
  const open = new Map(openLines(sql, input.studentId).filter(line => line.remaining > 0).map(line => [line.id, line]))
  const pending = new Set(pendingLineIds(sql, input.studentId))
  const lines = input.lineIds.map(id => open.get(id))
  if (lines.some(line => !line)) return conflict('Ada tagihan yang sudah lunas atau tidak tersedia. Muat ulang halaman.')
  if (input.lineIds.some(id => pending.has(id))) return conflict('Ada tagihan yang sedang menunggu verifikasi transfer lain.')
  const total = lines.reduce((sum, line) => sum + line!.remaining, 0)
  const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_payment_requests (student_id, guardian_id, method_id, total, note, proof_key, proof_type, proof_size)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, input.studentId, userId, input.methodId, total, input.note, proof.key, proof.type, proof.size).one().id
  for (const line of lines) sql.exec('INSERT INTO schoolpay_payment_request_lines (request_id, line_id, amount) VALUES (?, ?, ?)', id, line!.id, line!.remaining)
  return requestOf(sql, id)!
}

type Row = {
  id: number; student_id: number; student_name: string; nis: string; class_name: string | null; guardian: string | null; method_name: string; total: number; note: string
  status: RequestStatus; created_at: string; decided_name: string | null; decided_at: string | null; reject_reason: string | null; proof_type: string
}
const FROM = `schoolpay_payment_requests r JOIN schoolpay_students s ON s.id = r.student_id JOIN schoolpay_methods m ON m.id = r.method_id
  LEFT JOIN users g ON g.id = r.guardian_id LEFT JOIN users d ON d.id = r.decided_by
  LEFT JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = (SELECT id FROM schoolpay_academic_years WHERE active = 1)
  LEFT JOIN schoolpay_classes c ON c.id = e.class_id`
const SELECT = `r.id, r.student_id, s.name AS student_name, s.nis, c.name AS class_name,
  CASE WHEN s.guardian_name <> '' AND s.guardian_phone = g.username THEN s.guardian_name || ' · ' || g.username ELSE g.username END AS guardian, m.name AS method_name, r.total, r.note, r.status, r.created_at,
  d.username AS decided_name, r.decided_at, r.reject_reason, r.proof_type`
const toRow = (row: Row): RequestRow => ({ id: row.id, studentId: row.student_id, studentName: row.student_name, nis: row.nis, className: row.class_name, guardian: row.guardian, methodName: row.method_name, total: row.total, status: row.status, createdAt: row.created_at })

function requestOf(sql: SqlStorage, id: number): PaymentRequest | null {
  const row = sql.exec<Row>(`SELECT ${SELECT} FROM ${FROM} WHERE r.id = ?`, id).toArray()[0]
  if (!row) return null
  const lines = sql.exec<{ line_id: number; amount: number; month: number | null; tariff: number; paid: number; type_name: string; year_name: string; start_year: number; type_sort: number }>(
    `SELECT rl.line_id, rl.amount, l.month, l.tariff, l.paid, t.name AS type_name, y.name AS year_name, y.start_year, t.sort AS type_sort
     FROM schoolpay_payment_request_lines rl JOIN schoolpay_invoice_lines l ON l.id = rl.line_id JOIN schoolpay_invoices i ON i.id = l.invoice_id
     JOIN schoolpay_payment_types t ON t.id = i.type_id JOIN schoolpay_academic_years y ON y.id = t.year_id WHERE rl.request_id = ?`, id).toArray()
    .sort((a, b) => a.start_year - b.start_year || a.type_sort - b.type_sort || schoolOrder(a.month) - schoolOrder(b.month))
    .map((line): RequestLine => ({ lineId: line.line_id, typeName: line.type_name, yearName: line.year_name, label: monthLabel(line.month, line.start_year), amount: line.amount, remaining: line.tariff - line.paid }))
  const tx = sql.exec<{ id: number; number: string; token: string; voided_at: string | null }>('SELECT id, number, token, voided_at FROM schoolpay_transactions WHERE request_id = ?', id).toArray()[0]
  return {
    ...toRow(row), note: row.note, decidedBy: row.decided_name, decidedAt: row.decided_at, rejectReason: row.reject_reason, proofType: row.proof_type,
    transaction: tx ? { id: tx.id, number: tx.number, token: tx.token, voided: tx.voided_at !== null } : null, lines,
  }
}

/** Staff see every request; a guardian only their own. Anyone else gets a 404. */
function reachable(sql: SqlStorage, actor: Actor, id: number): boolean {
  if (actor.role === 'bendahara' || actor.role === 'kasir') return sql.exec('SELECT 1 FROM schoolpay_payment_requests WHERE id = ?', id).toArray().length > 0
  return actor.role === 'wali' && sql.exec('SELECT 1 FROM schoolpay_payment_requests WHERE id = ? AND guardian_id = ?', id, actor.userId).toArray().length > 0
}

const LIST: ListSpec = {
  search: "(s.name || ' ' || s.nis || ' ' || s.guardian_name || ' ' || coalesce(g.username, ''))",
  // `waiting` (the default) puts transfers still to verify first, newest first; the rest follow, newest first
  sort: { created: 'r.id', total: 'r.total', waiting: "(r.status = 'menunggu')" },
  defaultSort: '-waiting',
  facets: { status: { column: 'r.status', values: { menunggu: 'menunggu', disetujui: 'disetujui', ditolak: 'ditolak', dibatalkan: 'dibatalkan' } } },
  tieBreaker: 'r.id',
}

/** Staff: every request (q, status facet, sort, page). A guardian: their own. */
export function listRequests(sql: SqlStorage, userId: number, search: string): ListPage<RequestRow> | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir', 'wali')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const own = actor.role === 'wali'
  const page = listPage<Row>(sql, FROM, SELECT, LIST, parseListQuery(params, LIST), own ? { where: 'r.guardian_id = ?', params: [userId] } : undefined)
  return { items: page.items.map(toRow), total: page.total }
}

export function getRequest(sql: SqlStorage, userId: number, id: number): PaymentRequest | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir', 'wali')
  if (isError(actor)) return actor
  return reachable(sql, actor, id) ? requestOf(sql, id)! : notFound('Permintaan')
}

/** Where the proof is, for the route that streams it from R2, after the same check as `getRequest`. */
export function requestProof(sql: SqlStorage, userId: number, id: number): Proof | SchoolpayError {
  const actor = actorOf(sql, userId)
  if (!actor.role || !reachable(sql, actor, id)) return notFound('Bukti transfer')
  const row = sql.exec<{ proof_key: string; proof_type: string; proof_size: number }>('SELECT proof_key, proof_type, proof_size FROM schoolpay_payment_requests WHERE id = ?', id).one()
  return { key: row.proof_key, type: row.proof_type, size: row.proof_size }
}

const decide = (sql: SqlStorage, id: number, status: RequestStatus, userId: number, reason: string | null) =>
  sql.exec(`UPDATE schoolpay_payment_requests SET status = ?, decided_by = ?, decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), reject_reason = ? WHERE id = ?`, status, userId, reason, id)

const pendingRow = (sql: SqlStorage, id: number) => sql.exec<{ status: RequestStatus; student_id: number; method_id: number; guardian_id: number | null }>(
  'SELECT status, student_id, method_id, guardian_id FROM schoolpay_payment_requests WHERE id = ?', id).toArray()[0]

/** Staff approve: every line is checked again against the current rows and a normal transaction is recorded, in one write. */
export function approveRequest(sql: SqlStorage, userId: number, id: number): PaymentRequest | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = pendingRow(sql, id)
  if (!row) return notFound('Permintaan')
  if (row.status !== 'menunggu') return conflict('Permintaan ini sudah diproses.')
  const lines = sql.exec<{ line_id: number; amount: number }>('SELECT line_id, amount FROM schoolpay_payment_request_lines WHERE request_id = ?', id).toArray()
  const recorded = record(sql, actor, { studentId: row.student_id, methodId: row.method_id, date: null, note: `Transfer wali #${id}`, lines: lines.map(line => ({ lineId: line.line_id, amount: line.amount })) }, id)
  if (isError(recorded)) return { ...recorded, error: `Tidak bisa disetujui: ${recorded.error} Tolak permintaan ini dengan alasannya.` }
  decide(sql, id, 'disetujui', userId, null)
  return requestOf(sql, id)!
}

/** Staff reject a pending request with a reason. */
export function rejectRequest(sql: SqlStorage, userId: number, id: number, value: unknown): PaymentRequest | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = pendingRow(sql, id)
  if (!row) return notFound('Permintaan')
  if (row.status !== 'menunggu') return conflict('Permintaan ini sudah diproses.')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan penolakan wajib diisi (paling banyak 300 karakter).')
  decide(sql, id, 'ditolak', userId, reason)
  return requestOf(sql, id)!
}

/** The guardian withdraws their own pending request. */
export function cancelRequest(sql: SqlStorage, userId: number, id: number): PaymentRequest | SchoolpayError {
  const actor = allow(sql, userId, 'wali')
  if (isError(actor)) return actor
  const row = pendingRow(sql, id)
  if (!row || row.guardian_id !== userId) return notFound('Permintaan')
  if (row.status !== 'menunggu') return conflict('Permintaan ini sudah diproses.')
  decide(sql, id, 'dibatalkan', userId, null)
  return requestOf(sql, id)!
}

/** How many requests wait for staff, for Beranda. */
export const pendingCount = (sql: SqlStorage) => sql.exec<{ n: number }>("SELECT count(*) AS n FROM schoolpay_payment_requests WHERE status = 'menunggu'").one().n
