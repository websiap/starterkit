import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { allow, schoolOf, type Actor } from './access'
import { writeAudit } from './audit'
import {
  asRecord, conflict, dateValue, invalid, isError, lineState, monthLabel, notFound, parseId, parsePay, schoolOrder, text,
  type CashierStudent, type MethodKind, type OpenLine, type PayInput, type Receipt, type ReceiptSchool, type SchoolpayError, type Transaction, type TransactionLine, type TransactionRow,
} from './contract'
import { nextNumber, receiptToken } from './counter'
import { missingTypes } from './invoices'
import { balanceOf, dateFor, insertEntry, mayVoid } from './savings'
import { studentById } from './students'

// The cashier (SPEC 6): one transaction pays many invoice lines. Every rule is checked here, inside one write, against
// the current rows (ported from ahwal-pb `signedPaymentTransaction.validateItems`). Signed carts (SPEC 6.4): a negative
// line takes credit off an overpaid line (bendahara only); the signed total decides what happens:
//   > 0  the rest is paid with the method (from savings with method Tabungan: a linked withdrawal)
//   = 0  credit moved to other lines: method Pemindahan
//   < 0  money goes back: a refund in cash/transfer, or a deposit to savings with method Tabungan

type OpenRow = { id: number; invoice_id: number; month: number | null; base_tariff: number; tariff: number; paid: number; type_name: string; year_name: string; start_year: number; type_sort: number }

/** Lines of the student's invoices that are not cancelled and not settled: something left, or overpaid. */
export function openLines(sql: SqlStorage, studentId: number): OpenLine[] {
  return sql.exec<OpenRow>(`SELECT l.id, l.invoice_id, l.month, l.base_tariff, l.tariff, l.paid, t.name AS type_name, y.name AS year_name, y.start_year, t.sort AS type_sort
    FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_payment_types t ON t.id = i.type_id
    JOIN schoolpay_academic_years y ON y.id = t.year_id
    WHERE i.student_id = ? AND i.cancelled_at IS NULL AND l.paid <> l.tariff`, studentId).toArray()
    .sort((a, b) => a.start_year - b.start_year || a.type_sort - b.type_sort || a.type_name.localeCompare(b.type_name) || schoolOrder(a.month) - schoolOrder(b.month))
    .map(row => ({
      id: row.id, invoiceId: row.invoice_id, typeName: row.type_name, yearName: row.year_name, month: row.month, label: monthLabel(row.month, row.start_year),
      baseTariff: row.base_tariff, tariff: row.tariff, paid: row.paid, remaining: row.tariff - row.paid, state: lineState(row.tariff, row.paid),
    }))
}

/** What the cashier sees for one student: open lines (oldest year first) and the savings balance. */
export function cashierStudent(sql: SqlStorage, userId: number, studentId: number): CashierStudent | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const student = studentById(sql, studentId)
  if (!student) return notFound('Siswa')
  return { student, lines: openLines(sql, studentId), savings: balanceOf(sql, studentId), missing: missingTypes(sql, studentId) }
}

type LineCheck = { id: number; tariff: number; paid: number; student_id: number; cancelled_at: string | null }

/** Checks a cart against the current rows; returns the method and date to record, or the first problem. */
function check(sql: SqlStorage, actor: Actor, input: PayInput): { methodId: number; kind: MethodKind; date: string; total: number } | SchoolpayError {
  const student = studentById(sql, input.studentId)
  if (!student) return notFound('Siswa')
  const method = sql.exec<{ id: number; kind: MethodKind; active: number; name: string }>('SELECT id, kind, active, name FROM schoolpay_methods WHERE id = ?', input.methodId).toArray()[0]
  if (!method || method.active !== 1) return invalid('Metode pembayaran tidak tersedia.')
  const date = dateFor(sql, actor, input.date)
  if (isError(date)) return date
  let total = 0
  for (const item of input.lines) {
    const line = sql.exec<LineCheck>(`SELECT l.id, l.tariff, l.paid, i.student_id, i.cancelled_at FROM schoolpay_invoice_lines l
      JOIN schoolpay_invoices i ON i.id = l.invoice_id WHERE l.id = ?`, item.lineId).toArray()[0]
    if (!line || line.student_id !== input.studentId) return invalid('Ada baris tagihan yang bukan milik siswa ini.')
    if (line.cancelled_at) return conflict('Ada tagihan yang sudah dibatalkan di keranjang.')
    const remaining = line.tariff - line.paid
    if (item.amount > 0 && item.amount > remaining) return conflict(remaining <= 0 ? 'Ada baris yang sudah lunas di keranjang. Muat ulang data siswa.' : `Jumlah melebihi sisa tagihan (Rp ${remaining.toLocaleString('id-ID')}). Kasir tidak menerima lebih bayar.`)
    if (item.amount < 0) {
      if (actor.role !== 'bendahara') return conflict('Hanya bendahara yang bisa memakai lebih bayar.')
      if (-item.amount > -remaining) return conflict(remaining >= 0 ? 'Baris negatif hanya untuk tagihan yang lebih bayar.' : `Lebih bayar baris ini hanya Rp ${(-remaining).toLocaleString('id-ID')}.`)
    }
    total += item.amount
  }
  if (!Number.isSafeInteger(total)) return invalid('Total tidak valid.')
  if (method.kind === 'offset' && total !== 0) return invalid('Metode Pemindahan hanya untuk keranjang yang totalnya Rp 0.')
  if (total === 0 && method.kind !== 'offset') return invalid('Total Rp 0: pilih metode Pemindahan.')
  if (total < 0 && actor.role !== 'bendahara') return conflict('Hanya bendahara yang bisa mengembalikan uang.')
  if (method.kind === 'savings' && total > 0) {
    const balance = balanceOf(sql, input.studentId)
    if (balance < total) return conflict(`Saldo tabungan ${student.name} hanya Rp ${balance.toLocaleString('id-ID')}, kurang dari total Rp ${total.toLocaleString('id-ID')}.`)
  }
  return { methodId: method.id, kind: method.kind, date, total }
}

/** Records a payment (SPEC 6.1, 6.2, 6.4) and returns its receipt. */
export function pay(sql: SqlStorage, userId: number, value: unknown): Receipt | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const input = parsePay(value)
  if (isError(input)) return input
  const id = record(sql, actor, input, null)
  return isError(id) ? id : receipt(sql, actor, id)!
}

/**
 * Checks a payment against the current rows and records it: the transaction, its lines, `paid` of each line, and a
 * linked savings entry for method Tabungan. Also the approval of a guardian's transfer (`requestId`). Returns its id.
 */
export function record(sql: SqlStorage, actor: Actor, input: PayInput, requestId: number | null): number | SchoolpayError {
  const userId = actor.userId
  const checked = check(sql, actor, input)
  if (isError(checked)) return checked
  const number = nextNumber(sql, 'payment', checked.date)
  const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_transactions (number, token, student_id, date, method_id, total, note, recorded_by, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, number, receiptToken(), input.studentId, checked.date, checked.methodId, checked.total, input.note, userId, requestId).one().id
  for (const item of input.lines) {
    sql.exec('INSERT INTO schoolpay_transaction_lines (transaction_id, line_id, amount) VALUES (?, ?, ?)', id, item.lineId, item.amount)
    sql.exec('UPDATE schoolpay_invoice_lines SET paid = paid + ? WHERE id = ?', item.amount, item.lineId)
  }
  if (checked.kind === 'savings') {
    insertEntry(sql, { studentId: input.studentId, date: checked.date, type: checked.total > 0 ? 'withdrawal' : 'deposit', amount: Math.abs(checked.total), methodId: checked.methodId, transactionId: id, note: `Transaksi ${number}`, recordedBy: userId })
  }
  if (input.lines.some(item => item.amount < 0)) {
    writeAudit(sql, actor, { action: 'Lebih bayar dipakai', detail: { nomor: number, total: checked.total, kredit: input.lines.filter(item => item.amount < 0).reduce((sum, item) => sum - item.amount, 0) } })
  }
  return id
}

// ---------- Reading ----------

type TxRow = {
  id: number; number: string; token: string; date: string; student_id: number; student_name: string; nis: string; guardian_phone: string; method_name: string; method_kind: MethodKind
  total: number; note: string; recorded_by: number | null; recorded_name: string | null; created_at: string; voided_at: string | null; voided_name: string | null; void_reason: string | null; printed: number
}
const TX = `SELECT t.id, t.number, t.token, t.date, t.student_id, s.name AS student_name, s.nis, s.guardian_phone, m.name AS method_name, m.kind AS method_kind,
  t.total, t.note, t.recorded_by, ru.username AS recorded_name, t.created_at, t.voided_at, vu.username AS voided_name, t.void_reason, t.printed
  FROM schoolpay_transactions t JOIN schoolpay_students s ON s.id = t.student_id JOIN schoolpay_methods m ON m.id = t.method_id
  LEFT JOIN users ru ON ru.id = t.recorded_by LEFT JOIN users vu ON vu.id = t.voided_by`

function transactionOf(sql: SqlStorage, row: TxRow): Transaction {
  const lines = sql.exec<{ line_id: number; amount: number; month: number | null; tariff: number; paid: number; type_name: string; year_name: string; start_year: number; type_sort: number }>(
    `SELECT tl.line_id, tl.amount, l.month, l.tariff, l.paid, ty.name AS type_name, y.name AS year_name, y.start_year, ty.sort AS type_sort
     FROM schoolpay_transaction_lines tl JOIN schoolpay_invoice_lines l ON l.id = tl.line_id JOIN schoolpay_invoices i ON i.id = l.invoice_id
     JOIN schoolpay_payment_types ty ON ty.id = i.type_id JOIN schoolpay_academic_years y ON y.id = ty.year_id WHERE tl.transaction_id = ?`, row.id).toArray()
    .sort((a, b) => a.start_year - b.start_year || a.type_sort - b.type_sort || schoolOrder(a.month) - schoolOrder(b.month))
    .map((line): TransactionLine => ({ lineId: line.line_id, typeName: line.type_name, yearName: line.year_name, label: monthLabel(line.month, line.start_year), amount: line.amount, remaining: line.tariff - line.paid }))
  const firstYear = lines.length ? sql.exec<{ name: string | null }>(`SELECT c.name FROM schoolpay_transaction_lines tl JOIN schoolpay_invoice_lines l ON l.id = tl.line_id
    JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_payment_types ty ON ty.id = i.type_id
    LEFT JOIN schoolpay_enrollments e ON e.student_id = i.student_id AND e.year_id = ty.year_id LEFT JOIN schoolpay_classes c ON c.id = e.class_id
    WHERE tl.transaction_id = ? ORDER BY ty.year_id DESC LIMIT 1`, row.id).toArray()[0]?.name ?? null : null
  const savings = sql.exec<{ number: string; type: 'deposit' | 'withdrawal' }>('SELECT number, type FROM schoolpay_savings WHERE transaction_id = ?', row.id).toArray()[0] ?? null
  return {
    id: row.id, number: row.number, token: row.token, date: row.date, studentId: row.student_id, studentName: row.student_name, nis: row.nis, className: firstYear,
    methodName: row.method_name, methodKind: row.method_kind, total: row.total, note: row.note, recordedBy: row.recorded_name, createdAt: row.created_at,
    voided: row.voided_at !== null, voidedAt: row.voided_at, voidedBy: row.voided_name, voidReason: row.void_reason, printed: row.printed, savings, lines,
  }
}


function receipt(sql: SqlStorage, actor: Actor, id: number): Receipt | null {
  const row = sql.exec<TxRow>(`${TX} WHERE t.id = ?`, id).toArray()[0]
  if (!row) return null
  return { ...transactionOf(sql, row), ...schoolOf(sql), guardianPhone: row.guardian_phone, voidable: row.voided_at === null && mayVoid(sql, actor, row.recorded_by, row.date) }
}

export function getReceipt(sql: SqlStorage, userId: number, id: number): Receipt | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  return receipt(sql, actor, id) ?? notFound('Transaksi')
}

/** The public receipt behind `/k/:token`: no internal ids, nothing about who recorded it. */
export type PublicReceipt = Omit<Receipt, 'id' | 'studentId' | 'recordedBy' | 'voidedBy' | 'voidable' | 'guardianPhone' | 'token' | 'printed'>
export function publicReceipt(sql: SqlStorage, token: string): PublicReceipt | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null
  const row = sql.exec<TxRow>(`${TX} WHERE t.token = ?`, token).toArray()[0]
  if (!row) return null
  const { id: _id, studentId: _s, recordedBy: _r, voidedBy: _v, token: _t, printed: _p, ...rest } = transactionOf(sql, row)
  return { ...rest, lines: rest.lines.map(line => ({ ...line, lineId: 0 })), ...schoolOf(sql) }
}

/** Marks a receipt printed; returns how many times it was printed before (a reprint says "Cetak ulang"). */
export function receiptPrinted(sql: SqlStorage, userId: number, id: number): { printed: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = sql.exec<{ printed: number }>('UPDATE schoolpay_transactions SET printed = printed + 1 WHERE id = ? RETURNING printed', id).toArray()[0]
  return row ? { printed: row.printed - 1 } : notFound('Transaksi')
}

/**
 * `{ reason }` (SPEC 6.5): each line's `paid` goes back, a linked savings entry is voided too, the number is kept. A
 * kasir voids only their own transactions dated today; the bendahara any. Refused when it would leave savings negative.
 */
export function voidTransaction(sql: SqlStorage, userId: number, id: number, value: unknown): Receipt | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = sql.exec<{ number: string; student_id: number; date: string; total: number; recorded_by: number | null; voided_at: string | null }>(
    'SELECT number, student_id, date, total, recorded_by, voided_at FROM schoolpay_transactions WHERE id = ?', id).toArray()[0]
  if (!row) return notFound('Transaksi')
  if (row.voided_at) return conflict('Transaksi ini sudah dibatalkan.')
  if (!mayVoid(sql, actor, row.recorded_by, row.date)) return conflict('Kasir hanya bisa membatalkan transaksi sendiri pada hari yang sama. Minta bendahara.')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi (paling banyak 300 karakter).')
  const linked = sql.exec<{ id: number; type: string; amount: number }>('SELECT id, type, amount FROM schoolpay_savings WHERE transaction_id = ? AND voided_at IS NULL', id).toArray()[0]
  if (linked?.type === 'deposit' && balanceOf(sql, row.student_id) - linked.amount < 0) return conflict('Setoran tabungan dari transaksi ini sudah terpakai; membatalkannya membuat saldo minus.')
  for (const line of sql.exec<{ line_id: number; amount: number }>('SELECT line_id, amount FROM schoolpay_transaction_lines WHERE transaction_id = ?', id).toArray()) {
    sql.exec('UPDATE schoolpay_invoice_lines SET paid = paid - ? WHERE id = ?', line.amount, line.line_id)
  }
  const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
  sql.exec(`UPDATE schoolpay_transactions SET voided_at = ${now}, voided_by = ?, void_reason = ? WHERE id = ?`, userId, reason, id)
  if (linked) sql.exec(`UPDATE schoolpay_savings SET voided_at = ${now}, voided_by = ?, void_reason = ? WHERE id = ?`, userId, reason, linked.id)
  writeAudit(sql, actor, { action: 'Transaksi dibatalkan', detail: { nomor: row.number, tanggal: row.date, total: row.total, alasan: reason } })
  return receipt(sql, actor, id)!
}

// ---------- Lists ----------

type ListRow = { id: number; number: string; date: string; student_id: number; student_name: string; nis: string; method_name: string; total: number; recorded_name: string | null; voided_at: string | null }

const TX_LIST: ListSpec = {
  search: "(t.number || ' ' || s.name || ' ' || s.nis)",
  sort: { date: 't.date', number: 't.number', total: 't.total' },
  defaultSort: '-date',
  facets: { status: { column: "CASE WHEN t.voided_at IS NULL THEN 'sah' ELSE 'batal' END", values: { sah: 'sah', batal: 'batal' } } },
  tieBreaker: 't.id',
}

/**
 * Transactions: q, sort, page, size, status (sah/batal), plus from, to (dates), metode (id), kasir (user id), siswa
 * (student id). A kasir sees only their own. Totals count the transactions not voided.
 */
export function listTransactions(sql: SqlStorage, userId: number, search: string): (ListPage<TransactionRow> & { sum: number }) | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const where: string[] = ['1 = 1']
  const values: SqlStorageValue[] = []
  const add = (clause: string, value: SqlStorageValue) => { where.push(clause); values.push(value) }
  const from = dateValue(params.get('from')); if (from) add('t.date >= ?', from)
  const to = dateValue(params.get('to')); if (to) add('t.date <= ?', to)
  const method = parseId(params.get('metode')); if (method) add('t.method_id = ?', method)
  const student = parseId(params.get('siswa')); if (student) add('t.student_id = ?', student)
  const cashier = actor.role === 'kasir' ? actor.userId : parseId(params.get('kasir')); if (cashier) add('t.recorded_by = ?', cashier)
  const table = `schoolpay_transactions t JOIN schoolpay_students s ON s.id = t.student_id JOIN schoolpay_methods m ON m.id = t.method_id LEFT JOIN users ru ON ru.id = t.recorded_by`
  const state = parseListQuery(params, TX_LIST)
  const page = listPage<ListRow>(sql, table, 't.id, t.number, t.date, t.student_id, s.name AS student_name, s.nis, m.name AS method_name, t.total, ru.username AS recorded_name, t.voided_at',
    TX_LIST, state, { where: where.join(' AND '), params: values })
  const status = state.filters.status ?? []
  const sum = status.length === 1 && status[0] === 'batal' ? 0 : sql.exec<{ s: number }>(`SELECT coalesce(sum(t.total), 0) AS s FROM ${table} WHERE ${where.join(' AND ')} AND t.voided_at IS NULL${state.q ? " AND (t.number || ' ' || s.name || ' ' || s.nis) LIKE ? ESCAPE '\\'" : ''}`,
    ...values, ...(state.q ? [`%${state.q.replace(/[\\%_]/g, '\\$&')}%`] : [])).one().s
  return {
    total: page.total, sum,
    items: page.items.map(row => ({ id: row.id, number: row.number, date: row.date, studentId: row.student_id, studentName: row.student_name, nis: row.nis, methodName: row.method_name, total: row.total, recordedBy: row.recorded_name, voided: row.voided_at !== null })),
  }
}
