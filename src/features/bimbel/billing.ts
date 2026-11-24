import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { actorOf, allow, reaches, scopeBranch, type Actor } from './access'
import { writeAudit } from './audit'
import {
  asRecord, conflict, invalid, isError, levelOf, notFound, parseId, text,
  type Bill, type BillStatus, type BimbelError, type GenerateResult, type Level, type OverdueRow,
} from './contract'
import { firstOfMonth, localDate, monthOf, yearOf } from './time'

// Tariff lookup, monthly bills, cancelling and the overdue list (SPEC 6.1, 6.2, 6.6). Paying is in payments.ts.

export type TariffRef = { id: number; amount: number }

/** The rate for a grade in the period starting `periodStart` (the first of a month): the latest `valid_from` not after it. */
export function tariffFor(sql: SqlStorage, grade: number, periodStart: string): TariffRef | null {
  return sql.exec<TariffRef>(`SELECT id, amount FROM bimbel_tariffs WHERE level = ? AND grade_min <= ? AND grade_max >= ? AND valid_from <= ?
    ORDER BY valid_from DESC, id DESC LIMIT 1`, levelOf(grade) as Level, grade, grade, periodStart).toArray()[0] ?? null
}

/** Inserts the bill of a student and month unless it exists (idempotent). Returns the id of the new bill, or null. */
export function insertBill(sql: SqlStorage, branchId: number, studentId: number, year: number, month: number, tariff: TariffRef): number | null {
  return sql.exec<{ id: number }>(`INSERT INTO bimbel_bills (branch_id, student_id, year, month, amount, tariff_id) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, year, month) DO NOTHING RETURNING id`, branchId, studentId, year, month, tariff.amount, tariff.id).toArray()[0]?.id ?? null
}

export const businessToday = (sql: SqlStorage) => localDate(getSetting(sql, 'bimbel.timezone'))

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

// ---------- Generating ----------

/**
 * One bill per active, non-archived student of the active branches in scope, for `year` and `month`, with
 * INSERT … ON CONFLICT DO NOTHING: running it twice creates nothing the second time. Students without a matching
 * tariff are named in `noTariff`. Does not check who may do it.
 */
export function generateFor(sql: SqlStorage, branchIds: number[] | null, year: number, month: number): GenerateResult {
  const period = firstOfMonth(year, month)
  const where = branchIds ? `AND s.branch_id IN (${branchIds.map(() => '?').join(', ')})` : ''
  const students = sql.exec<{ id: number; branch_id: number; name: string; grade: number }>(
    `SELECT s.id, s.branch_id, s.name, s.grade FROM bimbel_students s JOIN bimbel_branches b ON b.id = s.branch_id
     WHERE b.active = 1 AND s.status = 'aktif' AND s.archived_at IS NULL ${where} ORDER BY s.name COLLATE NOCASE`, ...(branchIds ?? [])).toArray()
  const result: GenerateResult = { created: 0, existing: 0, noTariff: [] }
  for (const student of students) {
    const tariff = tariffFor(sql, student.grade, period)
    if (!tariff) { result.noTariff.push(student.name); continue }
    if (insertBill(sql, student.branch_id, student.id, year, month, tariff) === null) result.existing++
    else result.created++
  }
  return result
}

/** Records that a month was generated for a branch (or all branches when `branchId` is null). */
export function recordRun(sql: SqlStorage, year: number, month: number, branchId: number | null, source: 'manual' | 'auto', created: number) {
  sql.exec('INSERT INTO bimbel_billing_runs (year, month, branch_id, source, created) VALUES (?, ?, ?, ?, ?)', year, month, branchId, source, created)
}

/** `{ year, month }` for the branch of the request (`null`: all branches, central admin only). Current or past months only. */
export function generateBills(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): GenerateResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const input = asRecord(value)
  const year = typeof input?.year === 'number' ? input.year : NaN
  const month = typeof input?.month === 'number' ? input.month : NaN
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2999) return invalid('Pilih bulan dan tahun yang valid.')
  const today = businessToday(sql)
  if (firstOfMonth(year, month) > firstOfMonth(yearOf(today), monthOf(today))) return invalid('Tagihan hanya dibuat untuk bulan ini atau bulan yang sudah lewat.')
  const result = generateFor(sql, scope.branch ? [scope.branch.id] : null, year, month)
  recordRun(sql, year, month, scope.branch?.id ?? null, 'manual', result.created)
  writeAudit(sql, actor, { action: 'Tagihan dibuat', branchId: scope.branch?.id ?? null, detail: { year, month, created: result.created, existing: result.existing, noTariff: result.noTariff.length } })
  return result
}

// ---------- Listing ----------

type Row = {
  id: number; branch_id: number; branch_name: string; student_id: number; student_name: string; parent_name: string; parent_phone: string
  grade: number; year: number; month: number; amount: number; paid: number; status: BillStatus; cancel_reason: string | null
}

const FROM = 'bimbel_bills x JOIN bimbel_students s ON s.id = x.student_id JOIN bimbel_branches b ON b.id = x.branch_id'
const COLUMNS = `x.id, x.branch_id, b.name AS branch_name, x.student_id, s.name AS student_name, s.parent_name, s.parent_phone, s.grade, x.year, x.month, x.amount, x.paid, x.status, x.cancel_reason`

export const billOf = (row: Row): Bill => ({
  id: row.id, branchId: row.branch_id, branchName: row.branch_name, studentId: row.student_id, studentName: row.student_name, parentName: row.parent_name,
  parentPhone: row.parent_phone, grade: row.grade, year: row.year, month: row.month, amount: row.amount, paid: row.paid, left: row.status === 'batal' ? 0 : row.amount - row.paid,
  status: row.status, cancelReason: row.cancel_reason,
})

const BILL_LIST: ListSpec = {
  search: 's.name',
  sort: { name: 's.name COLLATE NOCASE', amount: 'x.amount', paid: 'x.paid', status: 'x.status' },
  defaultSort: 'name',
  facets: { status: { column: 'x.status', values: { belum_bayar: 'belum_bayar', sebagian: 'sebagian', lunas: 'lunas', batal: 'batal' } } },
  tieBreaker: 'x.id',
}

/** `search`: bulan (`YYYY-MM`, default this month), cabang, q, status, sort, page, size. */
export function listBills(sql: SqlStorage, userId: number, search: string): ListPage<Bill> | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('cabang')
  const branchId = requested ? parseId(requested) : null
  if (requested && branchId === null) return invalid('Cabang tidak valid.')
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const today = businessToday(sql)
  const period = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(params.get('bulan') ?? '')
  const year = period ? Number(period[1]) : yearOf(today)
  const month = period ? Number(period[2]) : monthOf(today)
  const where = ['x.year = ?', 'x.month = ?']
  const values: SqlStorageValue[] = [year, month]
  if (scope.branch) { where.push('x.branch_id = ?'); values.push(scope.branch.id) }
  const page = listPage<Row>(sql, FROM, COLUMNS, BILL_LIST, parseListQuery(params, BILL_LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(billOf), total: page.total }
}

/** The open bills (not paid in full, not cancelled) of one student, oldest first: the pay sheet's list. */
export function openBills(sql: SqlStorage, userId: number, studentId: number): { items: Bill[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const owner = sql.exec<{ branch_id: number }>('SELECT branch_id FROM bimbel_students WHERE id = ?', studentId).toArray()[0]
  if (!owner || !reaches(actor, owner.branch_id)) return notFound('Siswa')
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.student_id = ? AND x.status IN ('belum_bayar', 'sebagian') ORDER BY x.year, x.month`, studentId).toArray()
  return { items: rows.map(billOf) }
}

// ---------- Cancelling ----------

/** `{ reason }`: only while nothing has been paid on the bill. */
export function cancelBill(sql: SqlStorage, userId: number, id: number, value: unknown): Bill | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Tagihan')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi.')
  if (row.status === 'batal') return conflict('Tagihan ini sudah dibatalkan.')
  const receipts = sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_receipts WHERE bill_id = ?', id).one().n
  if (row.paid > 0 || receipts > 0) return conflict('Tagihan yang sudah ada pembayarannya tidak dapat dibatalkan. Batalkan kwitansinya dulu (Admin Pusat).')
  sql.exec("UPDATE bimbel_bills SET status = 'batal', cancel_reason = ? WHERE id = ?", reason, id)
  writeAudit(sql, actor, { action: 'Tagihan dibatalkan', branchId: row.branch_id, detail: { billId: id, student: row.student_name, year: row.year, month: row.month, reason } })
  return billOf(sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).one())
}

// ---------- Overdue ----------

/** Bills of months before the current one that are `belum_bayar` or `sebagian`, grouped by student. */
export function overdue(sql: SqlStorage, userId: number, branchId: number | null): { items: OverdueRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const today = businessToday(sql)
  const start = yearOf(today) * 12 + monthOf(today) - 1
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.status IN ('belum_bayar', 'sebagian') AND (x.year * 12 + x.month - 1) < ? AND s.archived_at IS NULL
    ${scope.branch ? 'AND x.branch_id = ?' : ''} ORDER BY s.name COLLATE NOCASE, x.year, x.month`, start, ...(scope.branch ? [scope.branch.id] : [])).toArray()
  const byStudent = new Map<number, OverdueRow>()
  for (const row of rows) {
    const entry = byStudent.get(row.student_id) ?? { studentId: row.student_id, studentName: row.student_name, branchName: row.branch_name, parentName: row.parent_name, parentPhone: row.parent_phone, months: [], totalLeft: 0, oldest: { year: row.year, month: row.month } }
    entry.months.push({ billId: row.id, year: row.year, month: row.month, left: row.amount - row.paid })
    entry.totalLeft += row.amount - row.paid
    byStudent.set(row.student_id, entry)
  }
  return { items: [...byStudent.values()] }
}
