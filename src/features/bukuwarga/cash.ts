import { monthValue, FUTURE_DATE, closedMessage, type Method } from './contract'
import type { Actor } from './access'
import { today } from './time'

// The cash book (SPEC 6). Every entry goes through `addEntry` and `voidRow`, which keep the monthly totals in step.

export const DUES_CATEGORY = 1
export const OPENING_CATEGORY = 2

export const lastClosed = (sql: SqlStorage) => sql.exec<{ month: string }>('SELECT month FROM bukuwarga_closings ORDER BY month DESC LIMIT 1').toArray()[0]?.month ?? null
export const openingEntry = (sql: SqlStorage) => sql.exec<{ id: number; date: string; amount: number }>('SELECT id, date, amount FROM bukuwarga_entries WHERE category_id = 2 AND voided_at IS NULL').toArray()[0] ?? null

/** Whether `date` lies in or before the last closed month: nothing dated there changes any more. */
export function lockProblem(sql: SqlStorage, date: string): string | null {
  const closed = lastClosed(sql)
  return closed && date.slice(0, 7) <= closed ? closedMessage(closed) : null
}
/** Why money cannot be recorded on `date`, or null. */
export function dateProblem(sql: SqlStorage, date: string): string | null {
  if (date > today(sql)) return FUTURE_DATE
  const opening = openingEntry(sql)
  return lockProblem(sql, date) ?? (opening && date < opening.date ? 'Tanggal tidak boleh sebelum saldo awal.' : null)
}

const addTotal = (sql: SqlStorage, month: string, categoryId: number, amount: number) =>
  sql.exec('INSERT INTO bukuwarga_cash_months (month, category_id, total) VALUES (?, ?, ?) ON CONFLICT(month, category_id) DO UPDATE SET total = total + excluded.total', month, categoryId, amount)

export type NewEntry = { date: string; direction: 'in' | 'out'; categoryId: number; amount: number; method: Method; note: string; paymentId?: number; fileId?: number }
/** Checks nothing: the caller has. */
export function addEntry(sql: SqlStorage, actor: Actor, entry: NewEntry): number {
  const { id } = sql.exec<{ id: number }>(`INSERT INTO bukuwarga_entries (date, direction, category_id, amount, method, note, payment_id, file_id, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    entry.date, entry.direction, entry.categoryId, entry.amount, entry.method, entry.note, entry.paymentId ?? null, entry.fileId ?? null, actor.userId).one()
  addTotal(sql, entry.date.slice(0, 7), entry.categoryId, entry.amount)
  return id
}
export function voidRow(sql: SqlStorage, actor: Actor, id: number, reason: string) {
  const row = sql.exec<{ date: string; category_id: number; amount: number }>(`UPDATE bukuwarga_entries SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), voided_by = ?, void_reason = ?
    WHERE id = ? AND voided_at IS NULL RETURNING date, category_id, amount`, actor.userId, reason, id).toArray()[0]
  if (row) addTotal(sql, row.date.slice(0, 7), row.category_id, -row.amount)
}

/** Keeps the rows of one month: `bulan`, or the current one; `semua` keeps all. Lists show a month at a time, so a page never counts years of rows. */
export function inMonth(sql: SqlStorage, params: URLSearchParams, column: string, where: string[], values: SqlStorageValue[]) {
  if (params.get('bulan') === 'semua') return
  const month = monthValue(params.get('bulan')) ?? today(sql).slice(0, 7)
  where.push(`${column} BETWEEN ? AND ?`); values.push(`${month}-01`, `${month}-31`)
}
