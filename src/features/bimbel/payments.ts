import { getSetting } from '@/features/settings/read'
import { actorOf, allow, branchOf, manager, reaches, studentOf } from './access'
import { writeAudit } from './audit'
import {
  asRecord, conflict, invalid, isError, notFound, parsePayment, text,
  type BimbelError, type PayMethod, type ReceiptDetail, type ReceiptLine, type ReceiptSummary, type ReceiptView,
} from './contract'
import { randomToken } from './crypto'
import { businessToday } from './defaults'
import type { Branch } from './invoices'
import { isUpfront, payRank } from './periods'

// Payments (SPEC 6.6–6.8): one payment is one receipt, over any number of a student's invoices, split over their lines.
// Every check comes before the first write, so a refused payment leaves nothing behind.

// ---------- Recording ----------

/** An amount for one invoice line. */
type Share = { lineId: number; invoiceId: number; category: string; amount: number }
type Payment = { payerName: string; paidOn: string; method: PayMethod }

/** Writes a checked payment: the receipt, its allocations, what the invoices still ask for, and a cash entry per category. */
function record(sql: SqlStorage, userId: number, branch: Branch, student: { id: number; name: string }, payment: Payment, shares: Share[]): ReceiptSummary {
  const [year, month] = [payment.paidOn.slice(0, 4), payment.paidOn.slice(5, 7)]
  const { last } = sql.exec<{ last: number }>(`INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (?, ?, ?, 1)
    ON CONFLICT(branch_id, year, month) DO UPDATE SET last = last + 1 RETURNING last`, branch.id, Number(year), Number(month)).one()
  const number = `KW/${branch.code}/${year}/${month}/${String(last).padStart(4, '0')}`
  const amount = shares.reduce((sum, share) => sum + share.amount, 0)
  const { id } = sql.exec<{ id: number }>(`INSERT INTO bimbel_payments (branch_id, student_id, number, token, payer_name, paid_on, method, amount, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    branch.id, student.id, number, randomToken(22), payment.payerName, payment.paidOn, payment.method, amount, userId).one()
  for (const share of shares) sql.exec('INSERT INTO bimbel_allocations (line_id, amount, payment_id) VALUES (?, ?, ?)', share.lineId, share.amount, id)
  for (const [invoiceId, paid] of sumBy(shares, share => share.invoiceId)) sql.exec('UPDATE bimbel_invoices SET paid = paid + ?, owed = owed - ? WHERE id = ?', paid, paid, invoiceId)
  for (const [category, paid] of sumBy(shares, share => share.category)) {
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, recorded_by) VALUES (?, ?, 'masuk', ?, ?, ?, 'pembayaran', ?, ?)`,
      branch.id, payment.paidOn, category, paid, `${category}, ${student.name} (${number})`, id, userId)
  }
  return { id, number, amount }
}

function sumBy<K>(shares: Share[], key: (share: Share) => K): Map<K, number> {
  const sums = new Map<K, number>()
  for (const share of shares) sums.set(key(share), (sums.get(key(share)) ?? 0) + share.amount)
  return sums
}

/** What each line of an invoice still asks for, in the order money fills them: one-time fees, then a DP, then the rest. */
function openLines(sql: SqlStorage, invoiceId: number) {
  return sql.exec<{ id: number; period_key: string | null; category: string; left: number }>(`SELECT l.id, l.period_key, l.category,
      l.amount - coalesce((SELECT sum(a.amount) FROM bimbel_allocations a WHERE a.line_id = l.id AND a.voided_at IS NULL), 0) AS left
    FROM bimbel_invoice_lines l WHERE l.invoice_id = ? ORDER BY l.id`, invoiceId).toArray()
    .filter(line => line.left > 0).sort((a, b) => payRank(a.period_key) - payRank(b.period_key) || a.id - b.id)
}

/** `{ payerName, paidOn, method, invoices: [{ invoiceId, amount }] }`: one receipt for all of them. */
export function pay(sql: SqlStorage, userId: number, studentId: number, value: unknown): ReceiptSummary | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const input = parsePayment(value, businessToday(sql))
  if (isError(input)) return input
  const shares: Share[] = []
  for (const { invoiceId, amount } of input.invoices) {
    const invoice = sql.exec<{ owed: number; voided_at: string | null }>('SELECT owed, voided_at FROM bimbel_invoices WHERE id = ? AND student_id = ?', invoiceId, studentId).toArray()[0]
    if (!invoice) return notFound('Tagihan')
    if (invoice.voided_at) return conflict('Tagihan dibatalkan.')
    if (invoice.owed === 0) return conflict('Tagihan ini sudah lunas.')
    if (amount > invoice.owed) return invalid('Nominal harus antara Rp 1 dan sisa tagihan.')
    let rest = amount
    for (const line of openLines(sql, invoiceId)) {
      const share = Math.min(rest, line.left)
      if (share > 0) shares.push({ lineId: line.id, invoiceId, category: line.category, amount: share })
      rest -= share
    }
  }
  return record(sql, userId, branchOf(sql, student.branch_id)!, student, { ...input, payerName: input.payerName || student.parent_name }, shares)
}

/** Pays the one-time fees and the DP on invoices just issued, today (`payNow`). Null when nothing is due upfront. */
export function payUpfront(sql: SqlStorage, userId: number, branch: Branch, student: { id: number; name: string; parent_name: string }, invoiceIds: number[], method: PayMethod): ReceiptSummary | null {
  const shares = invoiceIds.flatMap(invoiceId => openLines(sql, invoiceId).filter(line => isUpfront(line.period_key)).map(line => ({ lineId: line.id, invoiceId, category: line.category, amount: line.left })))
  return shares.length ? record(sql, userId, branch, student, { payerName: student.parent_name, paidOn: businessToday(sql), method }, shares) : null
}

// ---------- Reading receipts ----------

type ReceiptRow = {
  id: number; branch_id: number; number: string; token: string; payer_name: string; paid_on: string; method: PayMethod; amount: number
  sent_at: string | null; voided_at: string | null; void_reason: string | null; student_name: string; parent_phone: string; branch_name: string; username: string | null
}

/** A payment without a number has no receipt (phase B: a transfer waiting for verification). */
const RECEIPT_SQL = `SELECT p.id, p.branch_id, p.number, p.token, p.payer_name, p.paid_on, p.method, p.amount, p.sent_at, p.voided_at, p.void_reason,
    s.name AS student_name, s.parent_phone, b.name AS branch_name, u.username
  FROM bimbel_payments p JOIN bimbel_students s ON s.id = p.student_id JOIN bimbel_branches b ON b.id = p.branch_id LEFT JOIN users u ON u.id = p.recorded_by
  WHERE p.number IS NOT NULL AND`

/** Counts, for each line, the payments before this one that still stand; a voided receipt keeps showing its own amount. */
function view(sql: SqlStorage, row: ReceiptRow): ReceiptView {
  const lines = sql.exec<{ description: string; amount: number; asked: number; earlier: number; before: number; others: number }>(`SELECT l.description, a.amount, l.amount AS asked,
      count(CASE WHEN o.id < a.id THEN 1 END) AS earlier, coalesce(sum(CASE WHEN o.id < a.id THEN o.amount END), 0) AS before, count(o.id) AS others
    FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id LEFT JOIN bimbel_allocations o ON o.line_id = a.line_id AND o.id <> a.id AND o.voided_at IS NULL
    WHERE a.payment_id = ? GROUP BY a.id ORDER BY a.id`, row.id).toArray().map(({ asked, earlier, before, others, ...line }): ReceiptLine => {
    const leftAfter = Math.max(0, asked - before - line.amount)
    return { ...line, leftAfter, installment: others === 0 && leftAfter === 0 ? null : earlier + 1 }
  })
  const { left } = sql.exec<{ left: number }>(`WITH touched AS (SELECT DISTINCT l.invoice_id FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id WHERE a.payment_id = ?1)
    SELECT coalesce(sum(l.amount - coalesce((SELECT sum(a.amount) FROM bimbel_allocations a WHERE a.line_id = l.id AND (a.payment_id = ?1 OR (a.voided_at IS NULL AND a.payment_id < ?1))), 0)), 0) AS left
    FROM touched t JOIN bimbel_invoice_lines l ON l.invoice_id = t.invoice_id`, row.id).one()
  return {
    number: row.number, businessName: getSetting(sql, 'bimbel.businessName'), footer: getSetting(sql, 'bimbel.receiptFooter'), branchName: row.branch_name, studentName: row.student_name,
    amount: row.amount, paidOn: row.paid_on, method: row.method, payerName: row.payer_name, recordedBy: row.username, lines, leftAfter: Math.max(0, left), voided: row.voided_at !== null, voidReason: row.void_reason,
  }
}

export function getReceipt(sql: SqlStorage, userId: number, id: number): ReceiptDetail | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<ReceiptRow>(`${RECEIPT_SQL} p.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Kwitansi')
  return { ...view(sql, row), id: row.id, token: row.token, sentAt: row.sent_at, parentPhone: row.parent_phone }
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

/** `{ reason }`. Central admin only: gives each amount back to its invoice, voids the cash entries, keeps the number. */
export function voidReceipt(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const payment = sql.exec<{ branch_id: number; number: string; amount: number; voided_at: string | null }>('SELECT branch_id, number, amount, voided_at FROM bimbel_payments WHERE id = ? AND number IS NOT NULL', id).toArray()[0]
  if (!payment) return notFound('Kwitansi')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi.', { reason: 'Alasan pembatalan wajib diisi.' })
  if (payment.voided_at) return conflict('Kwitansi ini sudah dibatalkan.')
  const now = new Date().toISOString()
  const back = sql.exec<{ invoice_id: number; amount: number }>('SELECT l.invoice_id, sum(a.amount) AS amount FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id WHERE a.payment_id = ? AND a.voided_at IS NULL GROUP BY l.invoice_id', id).toArray()
  for (const invoice of back) sql.exec('UPDATE bimbel_invoices SET paid = paid - ?, owed = owed + ? WHERE id = ?', invoice.amount, invoice.amount, invoice.invoice_id)
  sql.exec('UPDATE bimbel_allocations SET voided_at = ? WHERE payment_id = ? AND voided_at IS NULL', now, id)
  sql.exec('UPDATE bimbel_payments SET voided_at = ?, void_reason = ? WHERE id = ?', now, reason, id)
  sql.exec("UPDATE bimbel_cash SET voided_at = ? WHERE source = 'pembayaran' AND source_id = ? AND voided_at IS NULL", now, id)
  writeAudit(sql, actor, { action: 'Kwitansi dibatalkan', branchId: payment.branch_id, detail: { receiptId: id, number: payment.number, amount: payment.amount, reason } })
  return { ok: true }
}
