import { getSetting } from '@/features/settings/read'
import { branchOf, manager, reaches, scopeBranch } from './access'
import { fill } from './allocations'
import { writeAudit } from './audit'
import { asRecord, conflict, invalid, isError, notFound, text, type BimbelError, type InvoiceShare, type ReceiptSummary, type Transfer } from './contract'
import { nextReceipt, settle } from './payments'

// Transfers that wait until somebody found them on the bank statement (SPEC 6.12). `hold` in payments.ts keeps one; here an
// admin receives it, which is when the receipt, the allocations and the cash entries are made, or rejects it.

/** What a waiting payment `p` was meant for: `i.invoice_id` and `i.amount`. */
const PLAN = `(SELECT j.value ->> 'invoiceId' AS invoice_id, j.value ->> 'amount' AS amount, p.id AS payment_id FROM bimbel_payments p, json_each(p.plan) j WHERE p.status = 'menunggu'`

/** What an invoice `x` asks for, in words. */
export const LINES_SQL = "(SELECT group_concat(l.description, ', ') FROM (SELECT description FROM bimbel_invoice_lines WHERE invoice_id = x.id ORDER BY id) l)"

/** The invoices with a transfer that waits. Reads the waiting payments only, so nothing while there are none. */
export const waitingInvoices = (sql: SqlStorage): Set<number> =>
  new Set(sql.exec<{ invoice_id: number }>(`SELECT DISTINCT i.invoice_id FROM ${PLAN}) i`).toArray().map(row => row.invoice_id))

/** The waiting transfers of one student. */
export const waitingOf = (sql: SqlStorage, studentId: number) =>
  sql.exec<{ payerName: string; amount: number }>("SELECT payer_name AS payerName, amount FROM bimbel_payments WHERE student_id = ? AND status = 'menunggu' ORDER BY paid_on, id", studentId).toArray()

/** `Menunggu verifikasi`, oldest first, for a branch or (`null`, central admin) all of them. */
export function listTransfers(sql: SqlStorage, userId: number, branchId: number | null): { items: Transfer[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const [where, args] = scope.branch ? ['AND p.branch_id = ?', [scope.branch.id]] : ['', []]
  const plans = new Map<number, { invoices: string[]; surplus: number }>()
  for (const row of sql.exec<{ payment_id: number; amount: number; owed: number; lines: string }>(`SELECT i.payment_id, i.amount, x.owed,
      ${LINES_SQL} AS lines
    FROM ${PLAN} ${where}) i JOIN bimbel_invoices x ON x.id = i.invoice_id ORDER BY i.payment_id, x.due_on, x.id`, ...args)) {
    const plan = plans.get(row.payment_id) ?? { invoices: [], surplus: 0 }
    plan.invoices.push(row.lines)
    plan.surplus += Math.max(0, row.amount - row.owed)
    plans.set(row.payment_id, plan)
  }
  return {
    items: sql.exec<Omit<Transfer, 'invoices' | 'surplus' | 'reopens'> & { reopens: number }>(`SELECT p.id, p.student_id AS studentId, s.name AS studentName, s.grade, b.name AS branchName, p.payer_name AS payerName, p.paid_on AS paidOn, p.amount, u.username AS recordedBy, q.code, q.code IS NOT NULL AND q.status = 'terbuka' AS reopens
      FROM bimbel_payments p JOIN bimbel_students s ON s.id = p.student_id JOIN bimbel_branches b ON b.id = p.branch_id LEFT JOIN users u ON u.id = p.recorded_by LEFT JOIN bimbel_transfer_requests q ON q.id = p.request_id
      WHERE p.status = 'menunggu' ${where} ORDER BY p.paid_on, p.id`, ...args).toArray().map(row => ({ ...row, reopens: row.reopens === 1, ...plans.get(row.id) ?? { invoices: [], surplus: 0 } })),
  }
}

type Held = { id: number; branch_id: number; student_id: number; name: string; paid_on: string; amount: number; status: string; plan: string; request_id: number | null }

/** The actor and a transfer in their reach that still waits, or why not. Both admins may decide on it. */
function held(sql: SqlStorage, userId: number, id: number) {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const payment = sql.exec<Held>('SELECT p.id, p.branch_id, p.student_id, s.name, p.paid_on, p.amount, p.status, p.plan, p.request_id FROM bimbel_payments p JOIN bimbel_students s ON s.id = p.student_id WHERE p.id = ?', id).toArray()[0]
  if (!payment || !reaches(actor, payment.branch_id)) return notFound('Transfer')
  return payment.status === 'menunggu' ? { actor, payment } : conflict('Transfer ini sudah diproses.')
}

/**
 * `Verifikasi`: receives a waiting transfer. What its invoices still need of the chosen amounts goes to them, the rest to
 * the balance. The number and the cash entries follow the date of the transfer.
 */
export function verifyTransfer(sql: SqlStorage, userId: number, id: number): ReceiptSummary | BimbelError {
  const found = held(sql, userId, id)
  if (isError(found)) return found
  const { actor, payment } = found
  const branch = branchOf(sql, payment.branch_id)!
  const plan = JSON.parse(payment.plan) as InvoiceShare[]
  const shares = plan.flatMap(({ invoiceId, amount }) => fill(sql, invoiceId, amount))
  const rest = payment.amount - shares.reduce((sum, share) => sum + share.amount, 0)
  const code = payment.request_id && getSetting(sql, 'bimbel.uniqueCodePolicy') === 'pendapatan'
    ? sql.exec<{ code: number | null }>('SELECT code FROM bimbel_transfer_requests WHERE id = ?', payment.request_id).one().code ?? 0 : 0
  const codeIncome = Math.min(rest, code)
  const { number, token } = nextReceipt(sql, branch, payment.paid_on)
  sql.exec("UPDATE bimbel_payments SET status = 'diterima', number = ?, token = ?, verified_by = ?, verified_at = ? WHERE id = ?", number, token, userId, new Date().toISOString(), id)
  settle(sql, userId, branch, { id: payment.student_id, name: payment.name }, { id, number, paidOn: payment.paid_on }, shares, rest - codeIncome, plan.length ? 'Kelebihan bayar' : 'Setoran', codeIncome)
  // After `settle`: what the invoices owe has changed, which cancels an open request.
  if (payment.request_id) sql.exec("UPDATE bimbel_transfer_requests SET status = 'terpakai' WHERE id = ?", payment.request_id)
  writeAudit(sql, actor, { action: 'Transfer diverifikasi', branchId: branch.id, detail: { paymentId: id, studentId: payment.student_id, name: payment.name, number, amount: payment.amount } })
  return { id, number, amount: payment.amount }
}

/** `{ reason }`: the money never arrived. The payment stays as a record; its invoices, and the request it came from, were open all along. */
export function rejectTransfer(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const found = held(sql, userId, id)
  if (isError(found)) return found
  const { actor, payment } = found
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan wajib diisi.', { reason: 'Alasan wajib diisi.' })
  sql.exec("UPDATE bimbel_payments SET status = 'ditolak', reject_reason = ?, verified_by = ?, verified_at = ? WHERE id = ?", reason, userId, new Date().toISOString(), id)
  writeAudit(sql, actor, { action: 'Transfer ditolak', branchId: payment.branch_id, detail: { paymentId: id, studentId: payment.student_id, name: payment.name, amount: payment.amount, reason } })
  return { ok: true }
}
