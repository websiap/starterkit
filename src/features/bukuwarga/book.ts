import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { changing, communityOf, seeing } from './access'
import { writeAudit } from './audit'
import { OPENING_CATEGORY, addEntry, dateProblem, inMonth, lastClosed, lockProblem, openingEntry, voidRow } from './cash'
import {
  FUTURE_DATE, REASON_REQUIRED, addMonths, amountValue, asRecord, closedMessage, conflict, dateValue, invalid, isError, longDate, monthName, monthValue, notFound, parseId, rupiah, text,
  type AppError, type CashSummary, type Category, type Direction, type EntryRow, type Method, type Report,
} from './contract'
import { monthCounts } from './dues'
import { localDate, today } from './time'

// The cash book for officers: entries, categories, reports, and closing a month (SPEC 6).

/** The balance after `month` (now, without it), from the monthly totals. */
export const balance = (sql: SqlStorage, month = '9999-12') => sql.exec<{ total: number }>(
  "SELECT coalesce(sum(iif(c.direction = 'in', m.total, -m.total)), 0) AS total FROM bukuwarga_cash_months m JOIN bukuwarga_categories c ON c.id = m.category_id WHERE m.month <= ?", month).one().total

/** The first month of the book: the opening balance's, else the first entry's. */
const firstMonth = (sql: SqlStorage) => (openingEntry(sql)?.date ?? sql.exec<{ date: string }>('SELECT date FROM bukuwarga_entries WHERE voided_at IS NULL ORDER BY date LIMIT 1').toArray()[0]?.date)?.slice(0, 7) ?? null
const nextClose = (sql: SqlStorage) => { const closed = lastClosed(sql); return closed ? addMonths(closed, 1) : firstMonth(sql) }

/** Income and expense of `month`. The opening balance is not income: it counts as what the month started with. */
export function monthTotals(sql: SqlStorage, month: string) {
  const rows = sql.exec<{ id: number; name: string; direction: Direction; total: number }>(
    'SELECT c.id, c.name, c.direction, m.total FROM bukuwarga_cash_months m JOIN bukuwarga_categories c ON c.id = m.category_id WHERE m.month = ? AND m.total <> 0 ORDER BY c.id', month).toArray()
  const of = (direction: Direction) => rows.filter(row => row.direction === direction && row.id !== OPENING_CATEGORY).map(row => ({ name: row.name, amount: row.total }))
  const income = of('in'), expense = of('out'), sum = (list: { amount: number }[]) => list.reduce((all, row) => all + row.amount, 0)
  return { opening: balance(sql, addMonths(month, -1)) + (rows.find(row => row.id === OPENING_CATEGORY)?.total ?? 0), income, expense, totalIn: sum(income), totalOut: sum(expense), closing: balance(sql, month) }
}

export function summary(sql: SqlStorage, userId: number): CashSummary | AppError {
  const actor = seeing(sql, userId, 'cash')
  if (isError(actor)) return actor
  const month = monthTotals(sql, today(sql).slice(0, 7))
  return { balance: balance(sql), monthIn: month.totalIn, monthOut: month.totalOut, opening: openingEntry(sql), lastClosed: lastClosed(sql), nextClose: nextClose(sql) }
}

// ---------- Entries ----------

const SPEC: ListSpec = {
  search: "(c.name || ' ' || e.note)", sort: { date: 'e.date', amount: 'e.amount' }, defaultSort: '-date', tieBreaker: 'e.id',
  facets: { arah: { column: 'e.direction', values: { masuk: 'in', keluar: 'out' } }, metode: { column: 'e.method', values: { tunai: 'tunai', transfer: 'transfer' } } },
}
/** Newest first, one month (`bulan`) at a time. */
export function listEntries(sql: SqlStorage, userId: number, search: string): ListPage<EntryRow> | AppError {
  const actor = seeing(sql, userId, 'cash')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search), where: string[] = [], values: SqlStorageValue[] = []
  inMonth(sql, params, 'e.date', where, values)
  const page = listPage<{ id: number; date: string; direction: Direction; category: string; amount: number; method: Method; note: string; payment_id: number | null; voided: number; void_reason: string | null; by: string; photo: number | null }>(
    sql, 'bukuwarga_entries e JOIN bukuwarga_categories c ON c.id = e.category_id JOIN users u ON u.id = e.recorded_by',
    "e.id, e.date, e.direction, c.name AS category, e.amount, e.method, e.note, e.payment_id, e.voided_at IS NOT NULL AS voided, e.void_reason, coalesce(nullif(u.display_name, ''), u.username) AS by, e.file_id AS photo",
    SPEC, parseListQuery(params, SPEC), { where: where.join(' AND ') || '1 = 1', params: values })
  return { total: page.total, items: page.items.map(({ payment_id, void_reason, voided, ...row }) => ({ ...row, fromPayment: payment_id !== null, voided: voided === 1, voidReason: void_reason ?? '' })) }
}

/** `{ date, categoryId, amount, method, note? }`; the category gives the direction. */
export function createEntry(sql: SqlStorage, userId: number, value: unknown): { id: number } | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const input = asRecord(value), category = categories(sql).find(row => row.id === parseId(input.categoryId))
  const date = dateValue(input.date), amount = amountValue(input.amount, 1), note = text(input.note, 200, true)
  if (!category || category.archived) return invalid('Pilih kategori.')
  if (category.fixed) return invalid('Kategori ini diisi oleh aplikasi.')
  if (!date) return invalid('Isi tanggal.')
  if (amount === null) return invalid('Isi jumlah lebih dari 0.')
  if (input.method !== 'tunai' && input.method !== 'transfer') return invalid('Pilih tunai atau transfer.')
  if (note === null) return invalid('Catatan paling banyak 200 karakter.')
  const problem = dateProblem(sql, date)
  if (problem) return invalid(problem)
  return { id: addEntry(sql, actor, { date, direction: category.direction, categoryId: category.id, amount, method: input.method, note }) }
}

/** `{ date, amount, method }`: what was in the cash before the book starts. Nothing is dated before it. */
export function setOpeningBalance(sql: SqlStorage, userId: number, value: unknown): { id: number } | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const input = asRecord(value), date = dateValue(input.date), amount = amountValue(input.amount, 1)
  if (openingEntry(sql)) return conflict('Saldo awal sudah ada. Batalkan yang lama dulu.')
  if (!date) return invalid('Isi tanggal.')
  if (amount === null) return invalid('Isi jumlah lebih dari 0.')
  if (input.method !== 'tunai' && input.method !== 'transfer') return invalid('Pilih tunai atau transfer.')
  if (date > today(sql)) return invalid(FUTURE_DATE)
  const locked = lockProblem(sql, date)
  if (locked) return invalid(locked)
  if (sql.exec('SELECT 1 FROM bukuwarga_entries WHERE date < ? AND voided_at IS NULL LIMIT 1', date).toArray().length) return conflict('Sudah ada catatan sebelum tanggal saldo awal.')
  return { id: addEntry(sql, actor, { date, direction: 'in', categoryId: OPENING_CATEGORY, amount, method: input.method, note: '' }) }
}

export function voidEntry(sql: SqlStorage, userId: number, id: number, value: unknown): { voided: true } | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const row = sql.exec<{ date: string; amount: number; payment_id: number | null; voided_at: string | null; category: string }>(
    'SELECT e.date, e.amount, e.payment_id, e.voided_at, c.name AS category FROM bukuwarga_entries e JOIN bukuwarga_categories c ON c.id = e.category_id WHERE e.id = ?', id).toArray()[0]
  if (!row) return notFound('Catatan kas')
  if (row.payment_id !== null) return conflict('Catatan ini berasal dari pembayaran iuran.')
  const reason = text(asRecord(value).reason, 200)
  if (!reason) return invalid(REASON_REQUIRED)
  if (row.voided_at) return conflict('Catatan ini sudah dibatalkan.')
  const problem = lockProblem(sql, row.date)
  if (problem) return conflict(problem)
  voidRow(sql, actor, id, reason)
  writeAudit(sql, actor, 'cash', 'Catatan kas dibatalkan', `${row.category}, ${longDate(row.date)}`, rupiah(row.amount), reason)
  return { voided: true }
}

// ---------- Categories ----------

const categories = (sql: SqlStorage) => sql.exec<{ id: number; name: string; direction: Direction; fixed: number; archived_at: string | null }>('SELECT * FROM bukuwarga_categories ORDER BY direction, id').toArray()
  .map((row): Category => ({ id: row.id, name: row.name, direction: row.direction, fixed: row.fixed === 1, archived: row.archived_at !== null }))

export function listCategories(sql: SqlStorage, userId: number): { items: Category[] } | AppError {
  const actor = seeing(sql, userId, 'cash')
  return isError(actor) ? actor : { items: categories(sql) }
}
/** `{ name, direction }` adds one; `{ name, archived }` with an `id` changes it. An archived one only leaves the choices. */
export function saveCategory(sql: SqlStorage, userId: number, value: unknown, id = 0): Category | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const input = asRecord(value), all = categories(sql), old = all.find(row => row.id === id), name = text(input.name, 60), direction = old?.direction ?? input.direction
  if (id && !old) return notFound('Kategori')
  if (old?.fixed) return conflict('Kategori ini diisi oleh aplikasi.')
  if (!name) return invalid('Isi nama kategori, paling banyak 60 karakter.')
  if (direction !== 'in' && direction !== 'out') return invalid('Pilih pemasukan atau pengeluaran.')
  if (all.some(row => row.id !== id && row.direction === direction && row.name.toLowerCase() === name.toLowerCase())) return conflict('Nama kategori sudah dipakai.')
  const saved = old
    ? sql.exec<{ id: number }>('UPDATE bukuwarga_categories SET name = ?, archived_at = ? WHERE id = ? RETURNING id', name, input.archived === true ? today(sql) : null, id).one()
    : sql.exec<{ id: number }>('INSERT INTO bukuwarga_categories (name, direction) VALUES (?, ?) RETURNING id', name, direction).one()
  return categories(sql).find(row => row.id === saved.id)!
}

// ---------- Reports and closing ----------

export function reportOf(sql: SqlStorage, month: string): Report {
  const closed = sql.exec<{ houses_paid: number; houses_charged: number; closed_at: string; by: string }>(
    "SELECT x.houses_paid, x.houses_charged, x.closed_at, coalesce(nullif(u.display_name, ''), u.username) AS by FROM bukuwarga_closings x JOIN users u ON u.id = x.closed_by WHERE x.month = ?", month).toArray()[0]
  return {
    month, community: communityOf(sql), ...monthTotals(sql, month),
    // A closed month keeps the counts it was reported with (SPEC 6).
    houses: closed ? { paid: closed.houses_paid, charged: closed.houses_charged } : monthCounts(sql, month),
    closed: closed ? { at: localDate(sql, closed.closed_at), by: closed.by } : null,
  }
}
export function report(sql: SqlStorage, userId: number, value: string): Report | AppError {
  const actor = seeing(sql, userId, 'cash')
  if (isError(actor)) return actor
  const month = monthValue(value)
  return !month || month > today(sql).slice(0, 7) ? invalid('Pilih bulan ini atau sebelumnya.') : reportOf(sql, month)
}

export function closeMonth(sql: SqlStorage, userId: number, value: string): Report | AppError {
  const actor = changing(sql, userId, 'cash', 'cash')
  if (isError(actor)) return actor
  const month = monthValue(value), next = nextClose(sql)
  if (!month) return invalid('Bulan tidak valid.')
  if (month >= today(sql).slice(0, 7)) return conflict('Bulan berjalan belum bisa ditutup.')
  if (!next) return conflict('Belum ada catatan kas.')
  const closed = lastClosed(sql)
  if (closed && month <= closed) return conflict(closedMessage(month))
  if (month < next) return conflict(`Buku kas baru dimulai ${monthName(next)}.`)
  if (month > next) return conflict(`Tutup bulan ${monthName(next)} terlebih dahulu.`)
  const { closing, houses } = reportOf(sql, month)
  sql.exec('INSERT INTO bukuwarga_closings (month, balance, houses_paid, houses_charged, closed_by) VALUES (?, ?, ?, ?, ?)', month, closing, houses.paid, houses.charged, actor.userId)
  writeAudit(sql, actor, 'cash', 'Bulan ditutup', monthName(month), '', `Saldo ${rupiah(closing)}, ${houses.paid} dari ${houses.charged} rumah lunas`)
  return reportOf(sql, month)
}

/** `{ reason }`: only the admin, and only the latest closed month. */
export function reopenMonth(sql: SqlStorage, userId: number, value: string, body: unknown): Report | AppError {
  const actor = changing(sql, userId, 'admin', 'cash')
  if (isError(actor)) return actor
  const month = monthValue(value), reason = text(asRecord(body).reason, 200)
  if (!month || month !== lastClosed(sql)) return conflict('Hanya bulan terakhir yang ditutup yang bisa dibuka lagi.')
  if (!reason) return invalid(REASON_REQUIRED)
  const { balance: before } = sql.exec<{ balance: number }>('DELETE FROM bukuwarga_closings WHERE month = ? RETURNING balance', month).one()
  writeAudit(sql, actor, 'cash', 'Bulan dibuka lagi', monthName(month), `Saldo ${rupiah(before)}`, reason)
  return reportOf(sql, month)
}
