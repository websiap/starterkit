import { conflict, invalid, isError, notFound, type BimbelError, type InvoiceShare } from './contract'
import { payRank } from './periods'

// Money on invoice lines, whether it comes from a payment or from the balance (SPEC 6.6, 6.11). Together with credit notes
// (balance.ts) this is the only place that changes `paid` and `owed` of an invoice that stands. After every write, for each
// line and for the invoice: total = paid + owed + credited, where paid is what was allocated less what credit notes moved
// to the balance.

/** An amount for one invoice line. */
export type Share = { lineId: number; invoiceId: number; category: string; amount: number }
/** Where the money comes from: a payment, or a `pakai` row of the balance ledger. */
export type Source = { payment: number } | { balance: number }

const column = (source: Source) => 'payment' in source ? 'payment_id' : 'balance_id'
const idOf = (source: Source) => 'payment' in source ? source.payment : source.balance

/** For a line `l`: what credit notes that stand took off it, and what was paid on it and is still there. */
export const CREDITED_SQL = 'coalesce((SELECT sum(n.amount) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0)'
export const PAID_SQL = `(coalesce((SELECT sum(a.amount) FROM bimbel_allocations a WHERE a.line_id = l.id AND a.voided_at IS NULL), 0)
  - coalesce((SELECT sum(n.to_balance) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0))`

/** What each line of an invoice that stands still asks for, in the order money fills them: one-time fees, then a DP, then the rest. */
export function openLines(sql: SqlStorage, invoiceId: number) {
  return sql.exec<{ id: number; period_key: string | null; category: string; left: number }>(`SELECT l.id, l.period_key, l.category, l.amount - ${CREDITED_SQL} - ${PAID_SQL} AS left
    FROM bimbel_invoice_lines l WHERE l.invoice_id = (SELECT id FROM bimbel_invoices WHERE id = ? AND voided_at IS NULL) ORDER BY l.id`, invoiceId).toArray()
    .filter(line => line.left > 0).sort((a, b) => payRank(a.period_key) - payRank(b.period_key) || a.id - b.id)
}

/** Splits up to `amount` over the open lines of an invoice. */
export function fill(sql: SqlStorage, invoiceId: number, amount: number): Share[] {
  const shares: Share[] = []
  let rest = amount
  for (const line of openLines(sql, invoiceId)) {
    const share = Math.min(rest, line.left)
    if (share > 0) shares.push({ lineId: line.id, invoiceId, category: line.category, amount: share })
    rest -= share
  }
  return shares
}

/** What a student's invoice still asks for, or why no money can go to it. */
export function owedOn(sql: SqlStorage, studentId: number, invoiceId: number): number | BimbelError {
  const invoice = sql.exec<{ owed: number; voided_at: string | null }>('SELECT owed, voided_at FROM bimbel_invoices WHERE id = ? AND student_id = ?', invoiceId, studentId).toArray()[0]
  if (!invoice) return notFound('Tagihan')
  if (invoice.voided_at) return conflict('Tagihan dibatalkan.')
  return invoice.owed || conflict('Tagihan ini sudah lunas.')
}

/** The amounts an admin chose for a student's invoices, split over their lines, or why one is refused. Writes nothing. */
export function sharesFor(sql: SqlStorage, studentId: number, items: InvoiceShare[]): Share[] | BimbelError {
  const shares: Share[] = []
  for (const { invoiceId, amount } of items) {
    const owed = owedOn(sql, studentId, invoiceId)
    if (isError(owed)) return owed
    if (amount > owed) return invalid('Nominal harus antara Rp 1 dan sisa tagihan.')
    shares.push(...fill(sql, invoiceId, amount))
  }
  return shares
}

export function sumBy<K>(shares: Share[], key: (share: Share) => K): Map<K, number> {
  const sums = new Map<K, number>()
  for (const share of shares) sums.set(key(share), (sums.get(key(share)) ?? 0) + share.amount)
  return sums
}

/**
 * An open transfer request asks for what its invoices owed when it was sent. Call this after any change to what `invoiceId`
 * owes: the request then asks for the wrong sum, so it is cancelled and its amount can be given out again.
 */
export function cancelRequests(sql: SqlStorage, invoiceId: number) {
  sql.exec(`UPDATE bimbel_transfer_requests SET status = 'batal' WHERE status = 'terbuka' AND id IN
    (SELECT i.request_id FROM bimbel_transfer_request_invoices i JOIN bimbel_invoices x ON x.id = i.invoice_id WHERE i.invoice_id = ? AND i.amount <> x.owed)`, invoiceId)
}

/** Puts checked money on its lines. */
export function allocate(sql: SqlStorage, source: Source, shares: Share[]) {
  for (const share of shares) sql.exec(`INSERT INTO bimbel_allocations (line_id, amount, ${column(source)}) VALUES (?, ?, ?)`, share.lineId, share.amount, idOf(source))
  for (const [invoiceId, amount] of sumBy(shares, share => share.invoiceId)) {
    sql.exec('UPDATE bimbel_invoices SET paid = paid + ?, owed = owed - ? WHERE id = ?', amount, amount, invoiceId)
    cancelRequests(sql, invoiceId)
  }
}

/** Why this money cannot be taken off its lines, or null: a credit note already moved part of it to the balance. */
export function frozen(sql: SqlStorage, source: Source): BimbelError | null {
  return sql.exec(`SELECT 1 FROM bimbel_allocations a JOIN bimbel_credit_notes n ON n.line_id = a.line_id AND n.voided_at IS NULL AND n.to_balance > 0
    WHERE a.${column(source)} = ? AND a.voided_at IS NULL LIMIT 1`, idOf(source)).toArray().length
    ? conflict('Tagihan ini punya nota kredit yang sudah masuk saldo. Batalkan nota kreditnya dulu.') : null
}

/** Takes money off its lines again, so they are owed once more. The caller checked `frozen`. */
export function release(sql: SqlStorage, source: Source, now: string) {
  const back = sql.exec<{ invoice_id: number; amount: number }>(`SELECT l.invoice_id, sum(a.amount) AS amount FROM bimbel_allocations a JOIN bimbel_invoice_lines l ON l.id = a.line_id
    WHERE a.${column(source)} = ? AND a.voided_at IS NULL GROUP BY l.invoice_id`, idOf(source)).toArray()
  for (const invoice of back) {
    sql.exec('UPDATE bimbel_invoices SET paid = paid - ?, owed = owed + ? WHERE id = ?', invoice.amount, invoice.amount, invoice.invoice_id)
    cancelRequests(sql, invoice.invoice_id)
  }
  sql.exec(`UPDATE bimbel_allocations SET voided_at = ? WHERE ${column(source)} = ? AND voided_at IS NULL`, now, idOf(source))
}
