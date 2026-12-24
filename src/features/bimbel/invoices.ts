import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { manager, reaches, scopeBranch, studentOf } from './access'
import { owedChanged } from './allocations'
import { writeAudit } from './audit'
import { applyBalance, balanceOf, creditNotesOf, usesOf } from './balance'
import {
  asRecord, conflict, invalid, isError, monthValue, notFound, parseId, text,
  type ArrearsRow, type BimbelError, type Invoice, type InvoiceDetail, type InvoiceLine, type InvoiceList, type InvoicePayment, type InvoiceRun, type InvoiceStatus, type OpenInvoices, type ProgramReport,
} from './contract'
import { businessToday, roundingOf } from './defaults'
import { discountsIn } from './discounts'
import { CREDITED_SQL, PAID_SQL } from './line-money'
import { UNUSED_SQL } from './packages'
import { addMonths, draft, groupByDue, monthKey, periodsIn, type Draft, type Period } from './periods'
import { planOf, priceFor } from './programs'
import { firstOfMonth } from './time'
import { waitingInvoices, waitingOf } from './transfers'
import { OPEN_VISITS, releaseVisits, visitsDue } from './visits'

// Invoices (SPEC 6.4, 6.5): issuing what a month asks for, listing, voiding, overdue. An issued invoice never gains a
// line. The unique index on (enrollment_fee_id, period_key) is what makes issuing idempotent. Paying is in payments.ts,
// the balance and credit notes in balance.ts.

// ---------- Issuing ----------

export type Branch = { id: number; code: string }
/** A line to be: what a fee asks for, tied to the fee of the enrollment. */
export type NewLine = Draft & { feeId: number; category: string; /** The lessons it bills (visits.ts). */ visits?: number[] }

/** `INV/<CODE>/<yyyy>/<nnnnnn>`: a counter per branch and year of issue. */
export function nextNumber(sql: SqlStorage, branch: Branch, issuedOn: string): string {
  const year = Number(issuedOn.slice(0, 4))
  const { last } = sql.exec<{ last: number }>(`INSERT INTO bimbel_invoice_counters (branch_id, year, last) VALUES (?, ?, 1)
    ON CONFLICT(branch_id, year) DO UPDATE SET last = last + 1 RETURNING last`, branch.id, year).one()
  return `INV/${branch.code}/${year}/${String(last).padStart(6, '0')}`
}

/** One invoice per due date for these lines of one student, oldest due first. Returns the new ids. The caller checked everything, and calls `applyBalance` next. */
export function issue(sql: SqlStorage, branch: Branch, studentId: number, issuedOn: string, lines: NewLine[]): number[] {
  return groupByDue(lines).map((group) => {
    const total = group.lines.reduce((sum, line) => sum + line.amount - line.discount, 0)
    const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_invoices (number, branch_id, student_id, issued_on, due_on, total, owed) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
      nextNumber(sql, branch, issuedOn), branch.id, studentId, issuedOn, group.dueOn, total, total).one()
    for (const line of group.lines) {
      const { id: lineId } = sql.exec<{ id: number }>('INSERT INTO bimbel_invoice_lines (invoice_id, enrollment_fee_id, period_key, category, description, qty, unit_price, discount, amount, sessions) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
        id, line.feeId, line.key, line.category, line.description, line.qty ?? 1, line.amount / (line.qty ?? 1), line.discount, line.amount - line.discount, line.sessions ?? null).one()
      if (line.visits) sql.exec('UPDATE bimbel_student_attendance SET billed_line_id = ? WHERE id IN (SELECT value FROM json_each(?))', lineId, JSON.stringify(line.visits))
    }
    // A package of Rp 0 after its discount is settled at once.
    if (group.lines.some(line => line.sessions)) owedChanged(sql, id)
    return id
  })
}

type DueFee = {
  id: number; fee_item_id: number; amount: number | null; next_amount: number | null; next_from: string | null; plan_type: string; params: string
  name: string; category: string; start_on: string; student_id: number; student_name: string; grade: number; branch_id: number; code: string
}

/**
 * Issues what `year`-`month` asks for in the active branches in scope (null: all), or only for `enrollmentIds`: recurring
 * fees of active enrollments unless their period starts in a leave (`onLeave` in periods.ts), instalments unless they were waived, one-time fees that are not issued yet because they had no price
 * or were released for billing again, and a first session package that had no price (the next ones are ordered). Visits are
 * billed once their month is over, also after the enrollment ended: all that no line bills yet, up to `year`-`month` or, in the
 * running month, up to the one before; not when only `enrollmentIds` are asked for. A period some line already holds is skipped. Does not check who may do it.
 */
export function generateFor(sql: SqlStorage, branchIds: number[] | null, year: number, month: number, enrollmentIds: number[] | null = null): InvoiceRun {
  const ym = monthKey(firstOfMonth(year, month))
  const today = businessToday(sql)
  const rounding = roundingOf(sql)
  const closed = ym < monthKey(today) ? ym : addMonths(monthKey(today), -1)
  const fees = sql.exec<DueFee>(`SELECT f.id, f.fee_item_id, f.amount, f.next_amount, f.next_from, f.plan_type, f.params, i.name, i.category, e.start_on,
      s.id AS student_id, s.name AS student_name, s.grade, e.branch_id, b.code
    FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id JOIN bimbel_fee_items i ON i.id = f.fee_item_id
      JOIN bimbel_students s ON s.id = e.student_id JOIN bimbel_branches b ON b.id = e.branch_id
    WHERE b.active = 1 AND s.archived_at IS NULL AND CASE f.plan_type
        WHEN 'recurring' THEN e.status = 'aktif' AND NOT EXISTS (SELECT 1 FROM bimbel_enrollment_pauses u WHERE u.enrollment_id = e.id
          AND max(?, e.start_on) BETWEEN u.from_on AND coalesce(u.to_on, '9999-12-31'))
        WHEN 'installment' THEN f.waived = 0
        WHEN 'credit' THEN e.status = 'aktif' AND f.amount IS NULL
        WHEN 'usage' THEN ${enrollmentIds ? '0' : `EXISTS (SELECT 1 FROM ${OPEN_VISITS})`}
        ELSE e.status = 'aktif' AND (f.amount IS NULL OR substr(e.start_on, 1, 7) = ?) END
      ${branchIds ? `AND e.branch_id IN (${branchIds.map(() => '?').join(', ')})` : ''} ${enrollmentIds ? `AND e.id IN (${enrollmentIds.map(() => '?').join(', ')})` : ''}
    ORDER BY s.name COLLATE NOCASE, s.id, e.id, i.sort, i.id`, `${ym}-01`, ...(enrollmentIds ? [] : [`${addMonths(closed, 1)}-01`]), ym, ...(branchIds ?? []), ...(enrollmentIds ?? [])).toArray()
  const discounts = discountsIn(sql, ym)
  const visited = fees.some(fee => fee.plan_type === 'usage') ? discountsIn(sql, closed) : null
  const existing = new Set<number>()
  const noPrice = new Map<number, string>()
  const students = new Map<number, { branch: Branch; lines: NewLine[] }>()
  const add = (fee: DueFee, line: Period & { amount: number }, visits?: number[]) => {
    const student = students.get(fee.student_id) ?? { branch: { id: fee.branch_id, code: fee.code }, lines: [] }
    student.lines.push({ ...draft(line, today), feeId: fee.id, category: fee.category, visits })
    students.set(fee.student_id, student)
  }
  for (const fee of fees) {
    const start = monthKey(fee.start_on)
    if (start > ym) continue
    const plan = planOf(fee)
    if (plan.planType === 'usage') {
      const amount = fee.amount ?? priceFor(sql, fee.fee_item_id, fee.grade, closed)
      if (amount === null) { noPrice.set(fee.student_id, fee.student_name); continue }
      if (fee.amount === null) sql.exec('UPDATE bimbel_enrollment_fees SET amount = ? WHERE id = ?', amount, fee.id)
      const { period, visits } = visitsDue(sql, fee.id, { ...plan, name: fee.name, amount, discounts: visited!.get(fee.id) }, closed, today)!
      add(fee, { ...period, amount: period.amount! }, visits)
      continue
    }
    // A one-time fee or package that waited for its price is due in the first run that finds one, not only in its start month.
    const at = plan.planType === 'one_time' || plan.planType === 'credit' ? start : ym
    const due = (amount: number | null) => periodsIn({ ...plan, name: fee.name, amount, nextAmount: fee.next_amount, nextFrom: fee.next_from, discounts: discounts.get(fee.id) }, fee.start_on, at, rounding)
    if (!due(fee.amount).length) continue
    const amount = fee.amount ?? priceFor(sql, fee.fee_item_id, fee.grade, ym)
    if (amount === null) { noPrice.set(fee.student_id, fee.student_name); continue }
    if (fee.amount === null) sql.exec('UPDATE bimbel_enrollment_fees SET amount = ? WHERE id = ?', amount, fee.id)
    for (const period of due(amount)) {
      const held = sql.exec<{ invoice_id: number }>('SELECT invoice_id FROM bimbel_invoice_lines WHERE enrollment_fee_id = ? AND period_key = ? AND holds_period = 1', fee.id, period.key).toArray()[0]
      if (held) { existing.add(held.invoice_id); continue }
      add(fee, { ...period, amount: period.amount! })
    }
  }
  let created = 0
  for (const [studentId, { branch, lines }] of students) {
    const ids = issue(sql, branch, studentId, today, lines)
    applyBalance(sql, { id: studentId, branch_id: branch.id }, ids)
    created += ids.length
  }
  return { created, existing: existing.size, noPrice: [...noPrice.values()] }
}

/** Records that a month was generated for a branch (or all branches when `branchId` is null). */
export function recordRun(sql: SqlStorage, year: number, month: number, branchId: number | null, source: 'manual' | 'auto', created: number) {
  sql.exec('INSERT INTO bimbel_billing_runs (year, month, branch_id, source, created) VALUES (?, ?, ?, ?, ?)', year, month, branchId, source, created)
}

/** `{ year, month }` for the branch of the request (`null`: all branches, central admin only). Current or past months only. */
export function generateInvoices(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): InvoiceRun | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const input = asRecord(value)
  const year = typeof input?.year === 'number' ? input.year : NaN
  const month = typeof input?.month === 'number' ? input.month : NaN
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2999) return invalid('Pilih bulan dan tahun yang valid.')
  if (monthKey(firstOfMonth(year, month)) > monthKey(businessToday(sql))) return invalid('Tagihan hanya dibuat untuk bulan ini atau bulan yang sudah lewat.')
  const result = generateFor(sql, scope.branch ? [scope.branch.id] : null, year, month)
  recordRun(sql, year, month, scope.branch?.id ?? null, 'manual', result.created)
  writeAudit(sql, actor, { action: 'Tagihan dibuat', branchId: scope.branch?.id ?? null, detail: { year, month, created: result.created, existing: result.existing, noPrice: result.noPrice.length } })
  return result
}

// ---------- Reading ----------

type Row = {
  id: number; number: string; branch_id: number; branch_name: string; student_id: number; student_name: string; parent_name: string; parent_phone: string
  issued_on: string; due_on: string; total: number; paid: number; owed: number; voided_at: string | null; void_reason: string | null; status: InvoiceStatus
}

/** Derived, never stored (SPEC 6.5). Part of an invoice is settled when something was paid on it or credited. */
export const STATUS_SQL = "CASE WHEN x.voided_at IS NOT NULL THEN 'batal' WHEN x.owed = 0 THEN 'lunas' WHEN x.owed < x.total THEN 'sebagian' ELSE 'belum_bayar' END"
const FROM = 'bimbel_invoices x JOIN bimbel_students s ON s.id = x.student_id JOIN bimbel_branches b ON b.id = x.branch_id'
const COLUMNS = `x.id, x.number, x.branch_id, b.name AS branch_name, x.student_id, s.name AS student_name, s.parent_name, s.parent_phone, x.issued_on, x.due_on, x.total, x.paid, x.owed, x.voided_at, x.void_reason, ${STATUS_SQL} AS status`

/** Rows with their lines, read in one query per 100 invoices, and the mark of a transfer that waits. */
function withLines(sql: SqlStorage, rows: Row[]): Invoice[] {
  const waiting = waitingInvoices(sql)
  const lines = new Map<number, InvoiceLine[]>()
  for (let from = 0; from < rows.length; from += 100) {
    const ids = rows.slice(from, from + 100).map(row => row.id)
    for (const { invoice_id, ...line } of sql.exec<InvoiceLine & { invoice_id: number }>(`SELECT invoice_id, id, enrollment_fee_id AS feeId, period_key AS key, description, category, amount, discount FROM bimbel_invoice_lines WHERE invoice_id IN (${ids.map(() => '?').join(', ')}) ORDER BY id`, ...ids)) {
      lines.set(invoice_id, [...lines.get(invoice_id) ?? [], line])
    }
  }
  return rows.map(row => ({
    id: row.id, number: row.number, branchId: row.branch_id, branchName: row.branch_name, studentId: row.student_id, studentName: row.student_name, parentName: row.parent_name, parentPhone: row.parent_phone,
    issuedOn: row.issued_on, dueOn: row.due_on, total: row.total, paid: row.paid, owed: row.owed, status: row.status, voidReason: row.void_reason, lines: lines.get(row.id) ?? [], waiting: waiting.has(row.id),
  }))
}

const INVOICE_LIST: ListSpec = {
  search: "(s.name || ' ' || x.number)",
  sort: { name: 's.name COLLATE NOCASE', due: 'x.due_on', total: 'x.total', paid: 'x.paid', status: 'status' },
  defaultSort: 'name',
  facets: { status: { column: STATUS_SQL, values: { belum_bayar: 'belum_bayar', sebagian: 'sebagian', lunas: 'lunas', batal: 'batal' } } },
  tieBreaker: 'x.id',
}

/** Naming every branch lets the index on (branch_id, due_on) serve the central admin's view of all branches too. */
const inMonth = (branchId: number | null) => `x.branch_id ${branchId ? '= ?' : 'IN (SELECT id FROM bimbel_branches)'} AND x.due_on >= ? AND x.due_on < ?`
const monthArgs = (branchId: number | null, month: string) => [...(branchId ? [branchId] : []), `${month}-01`, `${addMonths(month, 1)}-01`]

/** `search`: bulan (the month invoices are due in, default this month), cabang, q, status, sort, page, size. */
export function listInvoices(sql: SqlStorage, userId: number, search: string): InvoiceList | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('cabang')
  const branchId = requested ? parseId(requested) : null
  if (requested && branchId === null) return invalid('Cabang tidak valid.')
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const branch = scope.branch?.id ?? null
  const args = monthArgs(branch, monthValue(params.get('bulan')) ?? monthKey(businessToday(sql)))
  const page = listPage<Row>(sql, FROM, COLUMNS, INVOICE_LIST, parseListQuery(params, INVOICE_LIST), { where: inMonth(branch), params: args })
  const totals = sql.exec<InvoiceList['totals']>(`SELECT coalesce(sum(x.total), 0) AS billed, coalesce(sum(x.paid), 0) AS paid, coalesce(sum(x.owed), 0) AS owed FROM bimbel_invoices x WHERE ${inMonth(branch)} AND x.voided_at IS NULL`, ...args).one()
  return { items: withLines(sql, page.items), total: page.total, totals: { ...totals } }
}

/** All invoices of a student, oldest due first; only the open ones with `open`. */
export const invoicesOf = (sql: SqlStorage, studentId: number, open: boolean) =>
  withLines(sql, sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.student_id = ? ${open ? 'AND x.owed > 0' : ''} ORDER BY x.due_on, x.id`, studentId).toArray())

/** What the pay sheet needs: a student's open invoices, balance and waiting transfers. */
export function openInvoices(sql: SqlStorage, userId: number, studentId: number): OpenInvoices | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  return studentOf(sql, actor, studentId) ? { items: invoicesOf(sql, studentId, true), balance: balanceOf(sql, studentId), waiting: waitingOf(sql, studentId) } : notFound('Siswa')
}

export function getInvoice(sql: SqlStorage, userId: number, id: number): InvoiceDetail | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Tagihan')
  const payments = sql.exec<Omit<InvoicePayment, 'voided'> & { voidedAt: string | null }>(`SELECT p.id, p.number, sum(a.amount) AS amount, p.paid_on AS paidOn, p.method, p.voided_at AS voidedAt, p.void_reason AS voidReason, p.sent_at AS sentAt, u.username AS recordedBy
    FROM bimbel_invoice_lines l JOIN bimbel_allocations a ON a.line_id = l.id JOIN bimbel_payments p ON p.id = a.payment_id LEFT JOIN users u ON u.id = p.recorded_by
    WHERE l.invoice_id = ? GROUP BY p.id ORDER BY p.paid_on, p.id`, id).toArray().map(({ voidedAt, ...payment }) => ({ ...payment, voided: voidedAt !== null }))
  const money = new Map(sql.exec<{ id: number; paid: number; credited: number; sessions: number | null; unused: number; used: number }>(`SELECT l.id, ${PAID_SQL} AS paid, ${CREDITED_SQL} AS credited, l.sessions, ${UNUSED_SQL} AS unused,
      (SELECT count(*) FROM bimbel_session_lots t JOIN bimbel_student_attendance s ON s.lot_id = t.id WHERE t.line_id = l.id) AS used
    FROM bimbel_invoice_lines l WHERE l.invoice_id = ?`, id).toArray().map(({ id, sessions, unused, used, ...line }) => [id, { ...line, pack: sessions === null ? null : { sessions, unused, used } }]))
  const [invoice] = withLines(sql, [row])
  const related = sql.exec<{ id: number; number: string; voided: number; base: number }>(`SELECT o.id, o.number, o.voided_at IS NOT NULL AS voided, o.id = x.late_of AS base FROM bimbel_invoices x JOIN bimbel_invoices o ON o.id = x.late_of OR o.late_of = x.id WHERE x.id = ?`, id).toArray()
    .map(({ voided, base, ...other }) => ({ ...other, voided: voided === 1, base: base === 1 }))
  return { ...invoice!, lateOf: related.find(other => other.base) ?? null, lateFee: related.find(other => !other.base) ?? null, lines: invoice!.lines.map(line => ({ ...line, ...money.get(line.id)! })), payments, uses: usesOf(sql, id), creditNotes: creditNotesOf(sql, 'x.id', id) }
}

// ---------- Voiding ----------

/**
 * Voids invoices nothing was paid on or credited. The lines keep their periods, so they are never billed again. An unpaid
 * late fee goes with the invoice it is for.
 */
export function voidUnpaid(sql: SqlStorage, ids: number[], reason: string) {
  for (const id of ids) {
    sql.exec("UPDATE bimbel_invoices SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), void_reason = ?, owed = 0 WHERE id = ? AND owed = total AND voided_at IS NULL", reason, id)
    owedChanged(sql, id)
    const fee = sql.exec<{ id: number }>('SELECT f.id FROM bimbel_invoices f JOIN bimbel_invoices x ON x.id = f.late_of WHERE f.late_of = ? AND f.voided_at IS NULL AND x.voided_at IS NOT NULL', id).toArray()
    if (fee.length) voidUnpaid(sql, fee.map(row => row.id), 'Tagihan asalnya dibatalkan')
  }
}

/** `{ reason, again }`: only while nothing was paid or credited. `again` releases the periods and visits, so the next run for that month bills them once more. Voiding a late fee is `Hapus denda`: it never comes back. */
export function voidInvoice(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<{ branch_id: number; number: string; total: number; paid: number; owed: number; voided_at: string | null; late_of: number | null }>('SELECT branch_id, number, total, paid, owed, voided_at, late_of FROM bimbel_invoices WHERE id = ?', id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Tagihan')
  const input = asRecord(value)
  const reason = text(input?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi.', { reason: 'Alasan pembatalan wajib diisi.' })
  if (row.voided_at) return conflict('Tagihan ini sudah dibatalkan.')
  if (row.owed < row.total) return conflict(row.paid ? 'Tagihan ini sudah menerima pembayaran. Batalkan kwitansinya dulu atau buat nota kredit.' : 'Tagihan ini punya nota kredit. Batalkan nota kreditnya dulu.')
  const again = input?.again === true && row.late_of === null
  voidUnpaid(sql, [id], reason)
  if (again) {
    sql.exec('UPDATE bimbel_invoice_lines SET holds_period = 0 WHERE invoice_id = ?', id)
    releaseVisits(sql, id)
  }
  writeAudit(sql, actor, row.late_of === null ? { action: 'Tagihan dibatalkan', branchId: row.branch_id, detail: { invoiceId: id, number: row.number, total: row.total, reason, again } }
    : { action: 'Denda dihapus', branchId: row.branch_id, detail: { invoiceId: id, number: row.number, total: row.total, reason } })
  return { ok: true }
}

// ---------- Overdue and the report per program ----------

/** `Tunggakan`: open invoices whose due date has passed, grouped by student. Archived students are left out. */
export function overdue(sql: SqlStorage, userId: number, branchId: number | null): { items: ArrearsRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.owed > 0 AND x.due_on < ? AND s.archived_at IS NULL ${scope.branch ? 'AND x.branch_id = ?' : ''}
    ORDER BY s.name COLLATE NOCASE, s.id, x.due_on, x.id`, businessToday(sql), ...(scope.branch ? [scope.branch.id] : [])).toArray()
  const students = new Map<number, ArrearsRow>()
  for (const invoice of withLines(sql, rows)) {
    const row = students.get(invoice.studentId) ?? { studentId: invoice.studentId, studentName: invoice.studentName, branchName: invoice.branchName, parentName: invoice.parentName, parentPhone: invoice.parentPhone, invoices: [], owed: 0, oldestDue: invoice.dueOn }
    row.invoices.push({ id: invoice.id, number: invoice.number, dueOn: invoice.dueOn, owed: invoice.owed, lines: invoice.lines, waiting: invoice.waiting })
    row.owed += invoice.owed
    students.set(invoice.studentId, row)
  }
  return { items: [...students.values()] }
}

/** What the invoices due in a month ask for, what was credited, and what was paid (from the balance too), per program and category. */
export function programReport(sql: SqlStorage, userId: number, branchId: number | null, bulan: string | null): ProgramReport | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const branch = scope.branch?.id ?? null
  const month = monthValue(bulan) ?? monthKey(businessToday(sql))
  const items = sql.exec<ProgramReport['items'][number]>(`SELECT coalesce(p.name, 'Lainnya') AS program, l.category, sum(l.amount) AS billed,
      sum(${CREDITED_SQL}) AS credited, sum(${PAID_SQL}) AS paid
    FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id LEFT JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id
      LEFT JOIN bimbel_enrollments e ON e.id = f.enrollment_id LEFT JOIN bimbel_programs p ON p.id = e.program_id
    WHERE ${inMonth(branch)} AND x.voided_at IS NULL GROUP BY e.program_id, l.category ORDER BY e.program_id IS NULL, e.program_id, billed DESC, l.category`, ...monthArgs(branch, month)).toArray()
  return { month, items }
}
