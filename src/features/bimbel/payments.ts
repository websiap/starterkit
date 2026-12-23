import { getSetting } from '@/features/settings/read'
import { actorOf, allow, reaches, type Actor } from './access'
import { writeAudit } from './audit'
import { businessToday } from './defaults'
import {
  asRecord, conflict, invalid, isError, notFound, parsePayment, text,
  type BillReceipt, type BimbelError, type ReceiptDetail, type ReceiptSummary, type ReceiptView,
} from './contract'
import { randomToken } from './crypto'

// Paying bills, receipts, the public receipt page and voiding (SPEC 6.3–6.5). A payment is one write: it validates
// every line first and only then writes, so a failing line leaves nothing behind.

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

const statusOf = (paid: number, amount: number) => paid <= 0 ? 'belum_bayar' : paid >= amount ? 'lunas' : 'sebagian'

type BillRow = { id: number; branch_id: number; student_id: number; year: number; month: number; amount: number; paid: number; status: string }

/** `{ payerName, paidOn, method, lines: [{ billId, amount }] }`: one receipt and one cash entry per line. */
export function pay(sql: SqlStorage, userId: number, studentId: number, value: unknown): { receipts: ReceiptSummary[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = sql.exec<{ branch_id: number; parent_name: string }>('SELECT branch_id, parent_name FROM bimbel_students WHERE id = ?', studentId).toArray()[0]
  if (!student || !reaches(actor, student.branch_id)) return notFound('Siswa')
  const input = parsePayment(value, businessToday(sql))
  if (isError(input)) return input
  const bills: BillRow[] = []
  for (const line of input.lines) {
    const bill = sql.exec<BillRow>('SELECT id, branch_id, student_id, year, month, amount, paid, status FROM bimbel_bills WHERE id = ? AND student_id = ?', line.billId, studentId).toArray()[0]
    if (!bill) return notFound('Tagihan')
    if (bill.status === 'lunas') return conflict('Tagihan ini sudah lunas.')
    if (bill.status === 'batal') return conflict('Tagihan dibatalkan.')
    if (line.amount > bill.amount - bill.paid) return invalid('Nominal harus antara Rp 1 dan sisa tagihan.')
    bills.push(bill)
  }
  const code = sql.exec<{ code: string }>('SELECT code FROM bimbel_branches WHERE id = ?', student.branch_id).one().code
  const payer = input.payerName || student.parent_name
  const [year, month] = [input.paidOn.slice(0, 4), input.paidOn.slice(5, 7)]
  const receipts: ReceiptSummary[] = []
  input.lines.forEach((line, index) => {
    const bill = bills[index]!
    const last = sql.exec<{ last: number }>(`INSERT INTO bimbel_receipt_counters (branch_id, year, month, last) VALUES (?, ?, ?, 1)
      ON CONFLICT(branch_id, year, month) DO UPDATE SET last = last + 1 RETURNING last`, bill.branch_id, Number(year), Number(month)).one().last
    const number = `KW/${code}/${year}/${month}/${String(last).padStart(4, '0')}`
    const token = randomToken(22)
    const id = sql.exec<{ id: number }>(`INSERT INTO bimbel_receipts (bill_id, branch_id, number, token, payer_name, paid_on, method, amount, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, bill.id, bill.branch_id, number, token, payer, input.paidOn, input.method, line.amount, userId).one().id
    const paid = bill.paid + line.amount
    sql.exec('UPDATE bimbel_bills SET paid = ?, status = ? WHERE id = ?', paid, statusOf(paid, bill.amount), bill.id)
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, recorded_by) VALUES (?, ?, 'masuk', 'SPP', ?, ?, 'pembayaran', ?, ?)`,
      bill.branch_id, input.paidOn, line.amount, `SPP ${bill.month}/${bill.year} ${number}`, id, userId)
    receipts.push({ id, number, token, billId: bill.id, amount: line.amount, paidOn: input.paidOn, method: input.method, voided: false, sentAt: null })
  })
  return { receipts }
}

// ---------- Reading receipts ----------

type ReceiptRow = {
  id: number; bill_id: number; branch_id: number; number: string; token: string; payer_name: string; paid_on: string; method: 'tunai' | 'transfer'
  amount: number; recorded_by: number | null; sent_at: string | null; voided_at: string | null; void_reason: string | null
  year: number; month: number; bill_amount: number; student_name: string; parent_name: string; parent_phone: string; grade: number
  branch_name: string; username: string | null
}

const RECEIPT_SQL = `SELECT r.id, r.bill_id, r.branch_id, r.number, r.token, r.payer_name, r.paid_on, r.method, r.amount, r.recorded_by, r.sent_at, r.voided_at, r.void_reason,
  b.year, b.month, b.amount AS bill_amount, s.name AS student_name, s.parent_name, s.parent_phone, s.grade, br.name AS branch_name, u.username
  FROM bimbel_receipts r JOIN bimbel_bills b ON b.id = r.bill_id JOIN bimbel_students s ON s.id = b.student_id JOIN bimbel_branches br ON br.id = r.branch_id
  LEFT JOIN users u ON u.id = r.recorded_by`

function view(sql: SqlStorage, row: ReceiptRow): ReceiptView {
  const earlier = sql.exec<{ n: number; total: number }>('SELECT count(*) AS n, coalesce(sum(amount), 0) AS total FROM bimbel_receipts WHERE bill_id = ? AND id <= ? AND voided_at IS NULL', row.bill_id, row.id).one()
  const all = sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_receipts WHERE bill_id = ? AND voided_at IS NULL', row.bill_id).one().n
  const paidUntil = row.voided_at ? earlier.total + row.amount : earlier.total
  const position = row.voided_at ? earlier.n + 1 : earlier.n
  const single = all <= 1 && paidUntil >= row.bill_amount
  return {
    number: row.number, businessName: getSetting(sql, 'bimbel.businessName'), footer: getSetting(sql, 'bimbel.receiptFooter'), branchName: row.branch_name,
    studentName: row.student_name, parentName: row.parent_name, year: row.year, month: row.month, amount: row.amount, paidOn: row.paid_on, method: row.method,
    payerName: row.payer_name, recordedBy: row.username, billAmount: row.bill_amount, paidUntil, leftAfter: Math.max(0, row.bill_amount - paidUntil),
    installment: single ? null : position, voided: row.voided_at !== null, voidReason: row.void_reason,
  }
}

export function getReceipt(sql: SqlStorage, userId: number, id: number): ReceiptDetail | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<ReceiptRow>(`${RECEIPT_SQL} WHERE r.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Kwitansi')
  return { ...view(sql, row), id: row.id, billId: row.bill_id, token: row.token, sentAt: row.sent_at, parentPhone: row.parent_phone, grade: row.grade }
}

/** The receipt behind a private link, without internal ids, or null. Needs no session. */
export function publicReceipt(sql: SqlStorage, token: string): ReceiptView | null {
  if (!/^[A-Za-z0-9]{22}$/.test(token)) return null
  const row = sql.exec<ReceiptRow>(`${RECEIPT_SQL} WHERE r.token = ?`, token).toArray()[0]
  return row ? view(sql, row) : null
}

/** Every receipt of a bill, voided ones included, for the payment detail sheet. */
export function billReceipts(sql: SqlStorage, userId: number, billId: number): { items: BillReceipt[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const bill = sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_bills WHERE id = ?', billId).toArray()[0]
  if (!bill || !reaches(actor, bill.branch_id)) return notFound('Tagihan')
  const rows = sql.exec<ReceiptRow>(`${RECEIPT_SQL} WHERE r.bill_id = ? ORDER BY r.id`, billId).toArray()
  return { items: rows.map(row => ({ id: row.id, number: row.number, token: row.token, amount: row.amount, paidOn: row.paid_on, method: row.method, voided: row.voided_at !== null, voidReason: row.void_reason, sentAt: row.sent_at, recordedBy: row.username })) }
}

/** `Kirim WA` opened a message with this receipt: remember when. */
export function markSent(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_receipts WHERE id = ?', id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Kwitansi')
  sql.exec("UPDATE bimbel_receipts SET sent_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", id)
  return { ok: true }
}

// ---------- Voiding ----------

/** `{ reason }`. Central admin only: takes the amount off the bill, voids the cash entry, keeps the number. */
export function voidReceipt(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const receipt = sql.exec<{ id: number; bill_id: number; branch_id: number; number: string; amount: number; voided_at: string | null }>('SELECT id, bill_id, branch_id, number, amount, voided_at FROM bimbel_receipts WHERE id = ?', id).toArray()[0]
  if (!receipt) return notFound('Kwitansi')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi.')
  if (receipt.voided_at) return conflict('Kwitansi ini sudah dibatalkan.')
  const bill = sql.exec<BillRow>('SELECT id, branch_id, student_id, year, month, amount, paid, status FROM bimbel_bills WHERE id = ?', receipt.bill_id).one()
  const paid = bill.paid - receipt.amount
  sql.exec("UPDATE bimbel_receipts SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), void_reason = ? WHERE id = ?", reason, id)
  sql.exec('UPDATE bimbel_bills SET paid = ?, status = ? WHERE id = ?', paid, statusOf(paid, bill.amount), bill.id)
  sql.exec("UPDATE bimbel_cash SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE source = 'pembayaran' AND source_id = ? AND voided_at IS NULL", id)
  writeAudit(sql, actor, { action: 'Kwitansi dibatalkan', branchId: receipt.branch_id, detail: { receiptId: id, number: receipt.number, amount: receipt.amount, reason } })
  return { ok: true }
}
