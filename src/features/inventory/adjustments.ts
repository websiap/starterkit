// Stock adjustments (F7 S5): a count that found more or less than the books, damage, a revaluation. One document with
// lines; each line is one movement of the item, and the adjustment's own journal posts the value that moved against its
// account. Runs inside the Db Durable Object, inside `posting(...)`.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP } from '@/features/ledger/contract'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Adjustment, AdjustmentInput, AdjustmentLine, AdjustmentSummary } from './contract'
import { afterChange } from './documents'
import type { NewMovement } from './engine'
import { changeStock } from './movements'
import { adjustmentAccount } from './server'

const LIST: ListSpec = {
  search: "number || ' ' || reason || ' ' || memo",
  sort: { date: 'date', number: 'number COLLATE NOCASE' },
  defaultSort: '-date',
  facets: { kind: { column: 'kind', values: { quantity: 'quantity', value: 'value' } } },
}
const SUMMARY = '(SELECT a.id, a.number, a.date, a.kind, a.reason, a.memo, (SELECT count(*) FROM inventory_adjustment_lines l WHERE l.adjustment_id = a.id) AS lines FROM inventory_adjustments a)'

export const listAdjustments = (sql: SqlStorage, search: string): ListPage<AdjustmentSummary> =>
  listPage<AdjustmentSummary>(sql, SUMMARY, 'id, number, date, kind, reason, lines', LIST, parseListQuery(new URLSearchParams(search), LIST))

export function getAdjustment(sql: SqlStorage, id: number): Adjustment | null {
  const header = sql.exec<Omit<Adjustment, 'lines'>>(`SELECT a.id, a.number, a.date, a.kind, a.reason, a.memo, a.account_id, ac.code || ' ' || ac.name AS account_name, a.version,
      a.created_at, cu.username AS created_by_name, a.updated_at, uu.username AS updated_by_name
    FROM inventory_adjustments a JOIN accounts ac ON ac.id = a.account_id LEFT JOIN users cu ON cu.id = a.created_by LEFT JOIN users uu ON uu.id = a.updated_by WHERE a.id = ?`, id).toArray()[0]
  if (!header) return null
  // The value each line moved is its movement's cost (the movement points at the line it came from).
  const lines = sql.exec<AdjustmentLine>(`SELECT l.line_no, l.item_id, i.name AS item_name, u.name AS unit_name, l.quantity_change, l.value_change,
      (SELECT CASE m.direction WHEN 'in' THEN m.total_cost ELSE -m.total_cost END FROM stock_movements m WHERE m.source_type = 'adjustment' AND m.source_id = l.adjustment_id AND m.source_line_id = l.id) AS value_moved
    FROM inventory_adjustment_lines l JOIN items i ON i.id = l.item_id LEFT JOIN units u ON u.id = i.unit_id WHERE l.adjustment_id = ? ORDER BY l.line_no`, id).toArray()
  return { ...header, lines }
}

type Stored = { id: number; number: string; date: string; version: number }
const storedOf = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, date, version FROM inventory_adjustments WHERE id = ?', id).toArray()[0]
const missing = () => new LedgerError('Penyesuaian tidak ditemukan.', undefined, 404)

/** The account the other side posts to: income or expense, active, not a header. A stored one stays valid when it later goes inactive. */
function counterAccount(sql: SqlStorage, requested: number | null, keep: number | null): number {
  const id = requested ?? adjustmentAccount(sql)
  const row = sql.exec<{ type: string; active: number; children: number }>('SELECT type, active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', id).toArray()[0]
  if (!row) throw new LedgerError('Akun tidak ditemukan.', 'accountId')
  const root = accountType(row.type)?.root
  if (row.children > 0 || (root !== 'expense' && root !== 'income') || (!row.active && id !== keep)) throw new LedgerError('Pilih akun beban atau pendapatan yang aktif dan bukan akun induk.', 'accountId')
  return id
}

/**
 * Creates (`id` undefined) or updates an adjustment and posts its journal in the same write. Throws LedgerError; run it
 * inside `posting(...)`. A stale version, a locked date, an item that is not an inventory item, a decrease that would
 * leave negative stock, a revaluation below zero or on an item without stock: refused, nothing written.
 */
export function saveAdjustment(sql: SqlStorage, userId: number, input: AdjustmentInput, id?: number): { adjustment: Adjustment } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedOf(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Penyesuaian ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Penyesuaian')
  const had = new Set(stored ? sql.exec<{ item_id: number }>('SELECT item_id FROM inventory_adjustment_lines WHERE adjustment_id = ?', stored.id).toArray().map((row) => row.item_id) : [])

  input.lines.forEach((line, index) => {
    const item = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM items WHERE id = ?', line.itemId).toArray()[0]
    if (!item) throw new LedgerError('Barang tidak ditemukan.', `lines.${index}.itemId`)
    if (item.kind !== 'inventory') throw new LedgerError('Hanya barang persediaan yang bisa disesuaikan.', `lines.${index}.itemId`)
    if (!item.active && !had.has(line.itemId)) throw new LedgerError('Barang itu nonaktif.', `lines.${index}.itemId`)
  })
  const accountId = counterAccount(sql, input.accountId, stored ? sql.exec<{ account_id: number }>('SELECT account_id FROM inventory_adjustments WHERE id = ?', stored.id).one().account_id : null)
  const number = claimNumber(sql, 'adjustment', 'inventory_adjustments', input.number, stored ?? null)

  const adjustmentId = stored
    ? (sql.exec(`UPDATE inventory_adjustments SET number = ?, date = ?, kind = ?, account_id = ?, reason = ?, memo = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`,
      number, input.date, input.kind, accountId, input.reason, input.memo, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO inventory_adjustments (number, date, kind, account_id, reason, memo, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      number, input.date, input.kind, accountId, input.reason, input.memo, userId, userId).one().id
  sql.exec('DELETE FROM inventory_adjustment_lines WHERE adjustment_id = ?', adjustmentId)
  const lineIds = input.lines.map((line, index) => sql.exec<{ id: number }>(`INSERT INTO inventory_adjustment_lines (adjustment_id, line_no, item_id, quantity_change, value_change) VALUES (?, ?, ?, ?, ?) RETURNING id`,
    adjustmentId, index + 1, line.itemId, line.quantityChange, line.valueChange).one().id)

  // One movement per line. An increase without a value enters at the average cost (`average`); with one, at that value (`given`).
  const byItem = new Map<number, NewMovement[]>()
  input.lines.forEach((line, index) => {
    const base = { date: input.date, sourceLineId: lineIds[index]! }
    const move: NewMovement = input.kind === 'value'
      ? { ...base, direction: line.valueChange! > 0 ? 'in' : 'out', quantity: 0, givenCost: Math.abs(line.valueChange!), costBasis: 'given' }
      : line.quantityChange < 0 ? { ...base, direction: 'out', quantity: -line.quantityChange, givenCost: 0, costBasis: 'average' }
        : line.valueChange === null ? { ...base, direction: 'in', quantity: line.quantityChange, givenCost: 0, costBasis: 'average' }
          : { ...base, direction: 'in', quantity: line.quantityChange, givenCost: line.valueChange, costBasis: 'given' }
    byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), move])
  })
  const source = { type: 'adjustment', id: adjustmentId }
  try {
    afterChange(sql, changeStock(sql, source, [...byItem].map(([itemId, add]) => ({ itemId, add }))), source)
  } catch (error) {
    // The engine names a line's problem by its own fields; the form's field is the line's.
    if (error instanceof LedgerError && (error.field === 'quantity' || error.field === 'value' || error.field === 'cost')) throw new LedgerError(error.message, 'lines', error.status)
    throw error
  }
  return { adjustment: getAdjustment(sql, adjustmentId)! }
}

/** Deletes an adjustment, its lines, its movements, and its journal. Refused when the stock it added is already used, or its date is locked. */
export function deleteAdjustment(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedOf(sql, id)
  if (!books || !stored) throw missing()
  refuseDocumentDates(books, stored.date, stored.date, 'Penyesuaian')
  const source = { type: 'adjustment', id }
  afterChange(sql, changeStock(sql, source, []), source)
  unpostEntries(sql, source)
  sql.exec('DELETE FROM inventory_adjustment_lines WHERE adjustment_id = ?', id)
  sql.exec('DELETE FROM inventory_adjustments WHERE id = ?', id)
  return { deleted: true }
}
