import { manager, reaches, scopeBranch, studentOf } from './access'
import { owedOn } from './allocations'
import { writeAudit } from './audit'
import { asRecord, conflict, invalid, isError, moneyValue, notFound, parseInvoiceIds, parsePaidOn, type BimbelError, type FoundRequest, type InvoiceShare, type ReceiptSummary, type SentBill, type TransferRequest } from './contract'
import { businessToday, codesOn } from './defaults'
import { hold } from './payments'
import { addDays } from './time'
import { LINES_SQL, verifyTransfer } from './transfers'

// Transfer requests (SPEC 6.12): a bill sent with an exact amount, so that its transfer is recognised on the bank statement.
// The amount is unique among the open requests of all branches, because branches may share an account. A request is
// cancelled when what its invoices owe changes (`cancelRequests`), and lapses when somebody looks for its amount later.

const MAX_CODE = 999
/** Days a request can be found. */
const VALID_DAYS = 30

/** A transfer for request `q` was recorded and waits. */
const RESERVED = "EXISTS (SELECT 1 FROM bimbel_payments w WHERE w.request_id = q.id AND w.status = 'menunggu')"

/**
 * A code from 1 to `max` that is not taken: starts at a random one and walks up, wrapping around. Null when all are taken.
 * From shopkit's payment.ts.
 */
export function pickUniqueCode(taken: Set<number>, max: number, random: () => number = Math.random): number | null {
  const start = Math.floor(random() * max) + 1
  for (let i = 0; i < max; i++) {
    const code = ((start - 1 + i) % max) + 1
    if (!taken.has(code)) return code
  }
  return null
}

/** There is no job for lapsed requests: whoever looks for these amounts closes them first. One with a waiting transfer stays. */
function closeLapsed(sql: SqlStorage, from: number, to: number) {
  sql.exec(`UPDATE bimbel_transfer_requests AS q SET status = 'kedaluwarsa' WHERE q.status = 'terbuka' AND q.code IS NOT NULL AND q.payable BETWEEN ? AND ? AND q.expires_on < ? AND NOT ${RESERVED}`, from, to, businessToday(sql))
}

/** The codes nobody can use for this sum now: those of open requests, and of transfers that wait although their request was cancelled. */
const takenCodes = (sql: SqlStorage, amount: number) => new Set(sql.exec<{ payable: number }>(`SELECT payable FROM bimbel_transfer_requests WHERE status = 'terbuka' AND code IS NOT NULL AND payable BETWEEN ?1 AND ?2
    UNION SELECT amount FROM bimbel_payments WHERE status = 'menunggu' AND request_id IS NOT NULL AND amount BETWEEN ?1 AND ?2`, amount + 1, amount + MAX_CODE).toArray().map(row => row.payable - amount))

/**
 * `{ invoices: [id] }`: asks a student's parent to transfer what these invoices owe, with a code. The same invoices sent
 * again keep their request; otherwise older requests for any of them are cancelled.
 */
export function sendBill(sql: SqlStorage, userId: number, studentId: number, value: unknown): SentBill | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  if (!codesOn(sql)) return conflict('Kode unik sedang dimatikan.')
  const ids = parseInvoiceIds(asRecord(value)?.invoices)
  if (isError(ids)) return ids
  const invoices: InvoiceShare[] = []
  for (const invoiceId of ids) {
    const amount = owedOn(sql, studentId, invoiceId)
    if (isError(amount)) return amount
    invoices.push({ invoiceId, amount })
  }
  const amount = invoices.reduce((sum, invoice) => sum + invoice.amount, 0)
  closeLapsed(sql, amount + 1, amount + MAX_CODE)
  // At most one open request names an invoice, for what it owes now. One without a code is worth another try.
  const marks = ids.map(() => '?').join(', ')
  const open = sql.exec<{ id: number; code: number | null; payable: number; expires_on: string; invoices: string }>(`SELECT q.id, q.code, q.payable, q.expires_on,
      (SELECT group_concat(o.invoice_id) FROM (SELECT invoice_id FROM bimbel_transfer_request_invoices WHERE request_id = q.id ORDER BY invoice_id) o) AS invoices
    FROM bimbel_transfer_requests q WHERE q.status = 'terbuka' AND q.id IN (SELECT request_id FROM bimbel_transfer_request_invoices WHERE invoice_id IN (${marks}))`, ...ids).toArray()
  const same = open.find(request => request.code !== null && request.invoices === ids.join(','))
  if (same) return { id: same.id, amount, code: same.code, payable: same.payable, expiresOn: same.expires_on, reused: true }
  for (const request of open) sql.exec("UPDATE bimbel_transfer_requests SET status = 'batal' WHERE id = ?", request.id)
  const code = pickUniqueCode(takenCodes(sql, amount), MAX_CODE)
  const today = businessToday(sql), payable = amount + (code ?? 0), expiresOn = addDays(today, VALID_DAYS)
  const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_transfer_requests (branch_id, student_id, amount, code, payable, sent_on, expires_on) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
    student.branch_id, studentId, amount, code, payable, today, expiresOn).one()
  for (const invoice of invoices) sql.exec('INSERT INTO bimbel_transfer_request_invoices (request_id, invoice_id, amount) VALUES (?, ?, ?)', id, invoice.invoiceId, invoice.amount)
  writeAudit(sql, actor, { action: 'Tagihan dikirim', branchId: student.branch_id, detail: { requestId: id, studentId, name: student.name, amount: payable, code } })
  return { id, amount, code, payable, expiresOn, reused: false }
}

const FROM = 'bimbel_transfer_requests q JOIN bimbel_students s ON s.id = q.student_id JOIN bimbel_branches b ON b.id = q.branch_id'
const COLUMNS = 'q.id, q.student_id AS studentId, s.name AS studentName, s.grade, b.name AS branchName, q.code, q.payable'
const invoicesIn = (sql: SqlStorage, requestId: number) =>
  sql.exec<{ lines: string }>(`SELECT ${LINES_SQL} AS lines FROM bimbel_transfer_request_invoices i JOIN bimbel_invoices x ON x.id = i.invoice_id WHERE i.request_id = ? ORDER BY x.due_on, x.id`, requestId).toArray().map(row => row.lines)

/** `{ amount }`, as on the bank statement: the request that asks for exactly that, in the actor's reach, or null. */
export function findRequest(sql: SqlStorage, userId: number, value: unknown): { found: FoundRequest | null } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const amount = moneyValue(asRecord(value)?.amount)
  if (amount === null) return invalid('Nominal minimal Rp 1.')
  closeLapsed(sql, amount, amount)
  // A transfer that waits is found too when its request was cancelled meanwhile, so nobody records it twice.
  const waiting = sql.exec<{ paymentId: number; request_id: number; recordedBy: string | null }>(`SELECT p.id AS paymentId, p.request_id, u.username AS recordedBy FROM bimbel_payments p LEFT JOIN users u ON u.id = p.recorded_by
    WHERE p.status = 'menunggu' AND p.request_id IS NOT NULL AND p.amount = ?`, amount).toArray()[0]
  const row = sql.exec<Omit<FoundRequest, 'invoices' | 'waiting'> & { branch_id: number }>(`SELECT ${COLUMNS}, q.branch_id FROM ${FROM}
    WHERE ${waiting ? 'q.id = ?' : "q.payable = ? AND q.status = 'terbuka' AND q.code IS NOT NULL"}`, waiting?.request_id ?? amount).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return { found: null }
  const { branch_id: _, ...found } = row
  return { found: { ...found, invoices: invoicesIn(sql, row.id), waiting: waiting ? { paymentId: waiting.paymentId, recordedBy: waiting.recordedBy } : null } }
}

/** `{ paidOn, verify }`: records the transfer of a request, and with `verify` receives it at once: the statement is in view. */
export function recordRequest(sql: SqlStorage, userId: number, id: number, value: unknown): ReceiptSummary | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const request = sql.exec<{ branch_id: number; code: string; student_id: number; name: string; parent_name: string; payable: number; status: string; reserved: number }>(`SELECT q.branch_id, b.code, q.student_id, s.name, s.parent_name, q.payable, q.status, ${RESERVED} AS reserved FROM ${FROM} WHERE q.id = ?`, id).toArray()[0]
  if (!request || !reaches(actor, request.branch_id)) return notFound('Permintaan')
  if (request.status !== 'terbuka' || request.reserved) return conflict('Permintaan ini sudah diproses.')
  const input = asRecord(value)
  const paidOn = parsePaidOn(input?.paidOn, businessToday(sql))
  if (isError(paidOn)) return paidOn
  const plan = sql.exec<InvoiceShare>('SELECT invoice_id AS invoiceId, amount FROM bimbel_transfer_request_invoices WHERE request_id = ? ORDER BY invoice_id', id).toArray()
  const payment = hold(sql, userId, { id: request.branch_id, code: request.code }, request.student_id, { payerName: request.parent_name, paidOn, method: 'transfer' }, plan, request.payable, id)
  if (input?.verify === true) return verifyTransfer(sql, userId, payment.id)
  writeAudit(sql, actor, { action: 'Transfer dicatat', branchId: request.branch_id, detail: { paymentId: payment.id, studentId: request.student_id, name: request.name, amount: request.payable } })
  return payment
}

/** Requests shown in `Tagihan terkirim`: older ones are settled or lapsed long ago. */
const SHOWN = 100

/** `Tagihan terkirim`: the newest requests of a branch or (`null`, central admin) of all. */
export function listRequests(sql: SqlStorage, userId: number, branchId: number | null): { items: TransferRequest[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  return {
    items: sql.exec<Omit<TransferRequest, 'invoices'>>(`SELECT ${COLUMNS}, q.sent_on AS sentOn, q.expires_on AS expiresOn,
        CASE WHEN ${RESERVED} THEN 'menunggu' WHEN q.status = 'terbuka' AND q.expires_on < ? THEN 'kedaluwarsa' ELSE q.status END AS status
      FROM ${FROM} ${scope.branch ? 'WHERE q.branch_id = ?' : ''} ORDER BY q.id DESC LIMIT ${SHOWN}`, businessToday(sql), ...(scope.branch ? [scope.branch.id] : [])).toArray().map(row => ({ ...row, invoices: invoicesIn(sql, row.id) })),
  }
}
