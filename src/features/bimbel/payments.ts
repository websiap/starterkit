import { getSetting } from '@/features/settings/read'
import { actorOf, allow, branchOf, manager, reaches, studentOf } from './access'
import { allocate, frozen, openLines, release, sharesFor, sumBy, type Share } from './allocations'
import { writeAudit } from './audit'
import { balanceOf, incomeRow, post, reverse } from './balance'
import {
  asRecord, conflict, invalid, isError, notFound, parsePayment, text,
  type BimbelError, type InvoiceShare, type PayMethod, type ReceiptDetail, type ReceiptLine, type ReceiptSummary, type ReceiptView,
} from './contract'
import { randomToken } from './crypto'
import { businessToday } from './defaults'
import type { Branch } from './invoices'
import { usedSessions } from './packages'
import { isUpfront } from './periods'

// Payments (SPEC 6.6–6.8): one payment is one receipt, over any number of a student's invoices, split over their lines.
// Every check comes before the first write, so a refused payment leaves nothing behind. A transfer that has to be found on
// the bank statement first is only kept here (`hold`); transfers.ts receives or rejects it.

// ---------- Recording ----------

/** The cash category of money kept as balance. */
const BALANCE_CATEGORY = 'Saldo siswa'
/** The cash category of a unique code's rupiah. */
const CODE_CATEGORY = 'Pendapatan lain'
type Payment = { payerName: string; paidOn: string; method: PayMethod }
type Payer = { id: number; name: string }

/** The number a payment of this date gets, and the token of its public link. */
export function nextReceipt(sql: SqlStorage, branch: Branch, paidOn: string): { number: string; token: string } {
  const [year, month] = [paidOn.slice(0, 4), paidOn.slice(5, 7)]
  const { last } = sql.exec<{ last: number }>(`INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (?, ?, ?, 1)
    ON CONFLICT(branch_id, year, month) DO UPDATE SET last = last + 1 RETURNING last`, branch.id, Number(year), Number(month)).one()
  return { number: `KW/${branch.code}/${year}/${month}/${String(last).padStart(4, '0')}`, token: randomToken(22) }
}

/** Writes a checked payment whose money counts now. `excess` goes to the balance. */
function record(sql: SqlStorage, userId: number, branch: Branch, student: Payer, payment: Payment, shares: Share[], excess = 0): ReceiptSummary {
  const { number, token } = nextReceipt(sql, branch, payment.paidOn)
  const amount = shares.reduce((sum, share) => sum + share.amount, excess)
  const { id } = sql.exec<{ id: number }>(`INSERT INTO bimbel_payments (branch_id, student_id, number, token, payer_name, paid_on, method, amount, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    branch.id, student.id, number, token, payment.payerName, payment.paidOn, payment.method, amount, userId).one()
  settle(sql, userId, branch, student, { id, number, paidOn: payment.paidOn }, shares, excess, shares.length ? 'Kelebihan bayar' : 'Setoran')
  return { id, number, amount }
}

/** What a receipt does: its allocations, what the invoices still ask for, `excess` in the balance, and a cash entry per category. `codeIncome` is only that: income. */
export function settle(sql: SqlStorage, userId: number, branch: Branch, student: Payer, { id, number, paidOn }: { id: number; number: string; paidOn: string }, shares: Share[], excess: number, note: string, codeIncome = 0) {
  allocate(sql, { payment: id }, shares)
  if (excess) post(sql, { id: student.id, branch_id: branch.id }, excess, { kind: 'lebih', payment: id, note, by: userId })
  const categories = sumBy(shares, share => share.category)
  if (excess) categories.set(BALANCE_CATEGORY, (categories.get(BALANCE_CATEGORY) ?? 0) + excess)
  if (codeIncome) categories.set(CODE_CATEGORY, (categories.get(CODE_CATEGORY) ?? 0) + codeIncome)
  for (const [category, paid] of categories) {
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, recorded_by) VALUES (?, ?, 'masuk', ?, ?, ?, 'pembayaran', ?, ?)`,
      branch.id, paidOn, category, paid, `${category}, ${student.name} (${number})`, id, userId)
  }
}

const mustWait = (sql: SqlStorage, method: PayMethod) => method === 'transfer' && getSetting(sql, 'bimbel.verifyTransfers')

/** Keeps a checked transfer until it is found on the bank statement: no number, allocation or cash entry, only the amounts chosen. `requestId`: found by its exact amount. */
export function hold(sql: SqlStorage, userId: number, branch: Branch, studentId: number, payment: Payment, plan: InvoiceShare[], amount: number, requestId: number | null = null): ReceiptSummary {
  const { id } = sql.exec<{ id: number }>(`INSERT INTO bimbel_payments (branch_id, student_id, payer_name, paid_on, method, amount, recorded_by, status, plan, request_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'menunggu', ?, ?) RETURNING id`,
    branch.id, studentId, payment.payerName, payment.paidOn, payment.method, amount, userId, JSON.stringify(plan), requestId).one()
  return { id, number: null, amount }
}

/**
 * `{ payerName, paidOn, method, invoices: [{ invoiceId, amount }], received, toBalance }`: one receipt for all of them. What was
 * received above the amounts goes to the balance, when `toBalance` says so; a deposit has no invoices at all. With
 * `bimbel.verifyTransfers` a transfer only waits.
 */
export function pay(sql: SqlStorage, userId: number, studentId: number, value: unknown): ReceiptSummary | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const input = parsePayment(value, businessToday(sql))
  if (isError(input)) return input
  const shares = sharesFor(sql, studentId, input.invoices)
  if (isError(shares)) return shares
  const branch = branchOf(sql, student.branch_id)!, payment = { ...input, payerName: input.payerName || student.parent_name }
  return mustWait(sql, input.method) ? hold(sql, userId, branch, studentId, payment, input.invoices, input.invoices.reduce((sum, { amount }) => sum + amount, input.excess))
    : record(sql, userId, branch, student, payment, shares, input.excess)
}

/** Pays the one-time fees and the DP on invoices just issued, today (`payNow`). Null when nothing is due upfront. */
export function payUpfront(sql: SqlStorage, userId: number, branch: Branch, student: { id: number; name: string; parent_name: string }, invoiceIds: number[], method: PayMethod): ReceiptSummary | null {
  const shares = invoiceIds.flatMap(invoiceId => openLines(sql, invoiceId).filter(line => isUpfront(line.period_key)).map(line => ({ lineId: line.id, invoiceId, category: line.category, amount: line.left })))
  if (!shares.length) return null
  const payment = { payerName: student.parent_name, paidOn: businessToday(sql), method }
  if (!mustWait(sql, method)) return record(sql, userId, branch, student, payment, shares)
  // Verification fills the same lines again: money on an invoice reaches one-time fees and a DP first.
  const plan = [...sumBy(shares, share => share.invoiceId)].map(([invoiceId, amount]) => ({ invoiceId, amount }))
  return hold(sql, userId, branch, student.id, payment, plan, plan.reduce((sum, { amount }) => sum + amount, 0))
}

// ---------- Reading receipts ----------

type ReceiptRow = {
  id: number; branch_id: number; number: string; token: string; payer_name: string; paid_on: string; method: PayMethod; amount: number
  counted_at: string; sent_at: string | null; voided_at: string | null; void_reason: string | null; student_name: string; parent_phone: string; branch_name: string; username: string | null
}

/** A payment without a number has no receipt: a transfer that waits or was rejected. */
const RECEIPT_SQL = `SELECT p.id, p.branch_id, p.number, p.token, p.payer_name, p.paid_on, p.method, p.amount, coalesce(p.verified_at, p.created_at) AS counted_at, p.sent_at, p.voided_at, p.void_reason,
    s.name AS student_name, s.parent_phone, b.name AS branch_name, u.username
  FROM bimbel_payments p JOIN bimbel_students s ON s.id = p.student_id JOIN bimbel_branches b ON b.id = p.branch_id LEFT JOIN users u ON u.id = p.recorded_by
  WHERE p.number IS NOT NULL AND`

/** What credit notes that stood when a payment counted (`?2`) had taken off what line `l` owed. A later one changes no receipt. */
const CREDITED_THEN = 'coalesce((SELECT sum(n.amount - n.to_balance) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.at <= ?2 AND (n.voided_at IS NULL OR n.voided_at > ?2)), 0)'

/**
 * Counts, for each line, the money before this payment that still stands, from the balance too; a voided receipt keeps showing
 * its own amount.
 */
function view(sql: SqlStorage, row: ReceiptRow): ReceiptView {
  const lines = sql.exec<{ description: string; amount: number; asked: number; earlier: number; before: number; others: number }>(`SELECT l.description, a.amount, l.amount - ${CREDITED_THEN} AS asked,
      count(CASE WHEN o.id < a.id THEN 1 END) AS earlier, coalesce(sum(CASE WHEN o.id < a.id THEN o.amount END), 0) AS before, count(o.id) AS others
    FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id LEFT JOIN bimbel_allocations o ON o.line_id = a.line_id AND o.id <> a.id AND o.voided_at IS NULL
    WHERE a.payment_id = ?1 GROUP BY a.id ORDER BY a.id`, row.id, row.counted_at).toArray().map(({ asked, earlier, before, others, ...line }): ReceiptLine => {
    const leftAfter = Math.max(0, asked - before - line.amount)
    return { ...line, leftAfter, installment: others === 0 && leftAfter === 0 ? null : earlier + 1 }
  })
  const { left } = sql.exec<{ left: number }>(`WITH own AS (SELECT a.id, l.invoice_id FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id WHERE a.payment_id = ?1)
    SELECT coalesce(sum(l.amount - ${CREDITED_THEN} - coalesce((SELECT sum(a.amount) FROM bimbel_allocations a WHERE a.line_id = l.id AND (a.payment_id = ?1 OR (a.voided_at IS NULL AND a.id < (SELECT min(id) FROM own)))), 0)), 0) AS left
    FROM (SELECT DISTINCT invoice_id FROM own) t JOIN bimbel_invoice_lines l ON l.invoice_id = t.invoice_id`, row.id, row.counted_at).one()
  const saved = incomeRow(sql, 'payment_id', row.id)?.delta ?? 0
  return {
    number: row.number, businessName: getSetting(sql, 'bimbel.businessName'), footer: getSetting(sql, 'bimbel.receiptFooter'), branchName: row.branch_name, studentName: row.student_name,
    amount: row.amount, paidOn: row.paid_on, method: row.method, payerName: row.payer_name, recordedBy: row.username, lines, saved, codeIncome: lines.reduce((rest, line) => rest - line.amount, row.amount - saved), leftAfter: Math.max(0, left), voided: row.voided_at !== null, voidReason: row.void_reason,
  }
}

export function getReceipt(sql: SqlStorage, userId: number, id: number): ReceiptDetail | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<ReceiptRow>(`${RECEIPT_SQL} p.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Kwitansi')
  const { used } = sql.exec<{ used: number }>(`SELECT ${usedSessions('payment_id', '?')} AS used`, id).one()
  return { ...view(sql, row), id: row.id, token: row.token, sentAt: row.sent_at, parentPhone: row.parent_phone, used }
}

/** The receipt behind a private link, without internal ids, or null. Needs no session. */
export function publicReceipt(sql: SqlStorage, token: string): ReceiptView | null {
  if (!/^[A-Za-z0-9]{22}$/.test(token)) return null
  const row = sql.exec<ReceiptRow>(`${RECEIPT_SQL} p.token = ?`, token).toArray()[0]
  return row ? view(sql, row) : null
}

/** `Kirim WA` opened a message with this receipt: remember when. */
export function markSent(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_payments WHERE id = ? AND number IS NOT NULL', id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Kwitansi')
  sql.exec("UPDATE bimbel_payments SET sent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", id)
  return { ok: true }
}

// ---------- Voiding ----------

/** `{ reason }`. Central admin only: gives each amount back to its invoice, takes the excess out of the balance, voids the cash entries, keeps the number. */
export function voidReceipt(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const payment = sql.exec<{ student_id: number; branch_id: number; number: string; amount: number; voided_at: string | null }>('SELECT student_id, branch_id, number, amount, voided_at FROM bimbel_payments WHERE id = ? AND number IS NOT NULL', id).toArray()[0]
  if (!payment) return notFound('Kwitansi')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi.', { reason: 'Alasan pembatalan wajib diisi.' })
  if (payment.voided_at) return conflict('Kwitansi ini sudah dibatalkan.')
  const excess = incomeRow(sql, 'payment_id', id)
  if (excess && excess.delta > balanceOf(sql, payment.student_id)) return conflict('Kelebihan bayar dari kwitansi ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
  const stuck = frozen(sql, { payment: id })
  if (stuck) return stuck
  const now = new Date().toISOString()
  release(sql, { payment: id }, now)
  if (excess) reverse(sql, excess, userId, `Kwitansi ${payment.number} dibatalkan: ${reason}`)
  sql.exec('UPDATE bimbel_payments SET voided_at = ?, void_reason = ? WHERE id = ?', now, reason, id)
  sql.exec("UPDATE bimbel_cash SET voided_at = ? WHERE source = 'pembayaran' AND source_id = ? AND voided_at IS NULL", now, id)
  writeAudit(sql, actor, { action: 'Kwitansi dibatalkan', branchId: payment.branch_id, detail: { receiptId: id, number: payment.number, amount: payment.amount, reason } })
  return { ok: true }
}
