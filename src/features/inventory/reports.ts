// The stock reports (F7 S6): valuation at a date, a summary over a period, and one item's movements. Reads
// `stock_movements` only; the valuation also reads the ledger to check itself (AC-F7-01). Runs inside the Db Durable Object.
import { SOURCE_NUMBER } from '@/features/ledger/server'
import type { ItemMovements, StockSummary, StockSummaryRow, Valuation, ValuationGroup, ValuationItem, ValuationSource } from './contract'
import { averageCost } from './engine'

/** The last movement of an item at or before `?`, in the engine's order: the item's balance then. */
const BALANCE_AT = (column: string, operator: '<=' | '<') => `(SELECT m.${column} FROM stock_movements m WHERE m.item_id = i.id AND m.date ${operator} ? ORDER BY m.date DESC, m.direction DESC, m.seq DESC LIMIT 1)`

/**
 * What each inventory item holds at the end of `date` (quantity, value, average), grouped by the item's inventory
 * account, with each account's ledger balance beside it. Items with nothing on hand are left out unless `zero`.
 * `sources` lists, per account, what posted to it without stock (entries from before F7), net per document.
 */
export function valuation(sql: SqlStorage, date: string, zero = false): Valuation {
  const rows = sql.exec<{ item_id: number; code: string | null; name: string; unit_name: string | null; account_id: number; quantity: number; value: number }>(
    `SELECT i.id AS item_id, i.code, i.name, u.name AS unit_name, i.inventory_account_id AS account_id, ${BALANCE_AT('qty_after', '<=')} AS quantity, ${BALANCE_AT('value_after', '<=')} AS value
     FROM items i LEFT JOIN units u ON u.id = i.unit_id WHERE i.kind = 'inventory' AND i.inventory_account_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = i.id AND m.date <= ?) ORDER BY i.name COLLATE NOCASE`, date, date, date).toArray()
  const accounts = sql.exec<{ id: number; code: string; name: string; ledger: number }>(
    `SELECT a.id, a.code, a.name, coalesce((SELECT sum(e.debit - e.credit) FROM ledger_entries e WHERE e.account_id = a.id AND e.date <= ?), 0) AS ledger
     FROM accounts a WHERE a.type = 'inventory' ORDER BY a.code COLLATE NOCASE`, date).toArray()
  const groups: ValuationGroup[] = accounts.map((account) => {
    const items: ValuationItem[] = rows.filter((row) => row.account_id === account.id && (zero || row.quantity > 0 || row.value > 0))
      .map((row) => ({ item_id: row.item_id, code: row.code, name: row.name, unit_name: row.unit_name, quantity: row.quantity, average: row.quantity > 0 ? averageCost(1000, row.value, row.quantity) : 0, value: row.value }))
    return { account_id: account.id, account_code: account.code, account_name: account.name, items, value: rows.filter((row) => row.account_id === account.id).reduce((sum, row) => sum + row.value, 0), ledger: account.ledger }
  }).filter((group) => group.items.length > 0 || group.ledger !== 0)
  const sources = sql.exec<ValuationSource>(
    `SELECT e.account_id, e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, min(e.date) AS date, sum(e.debit - e.credit) AS amount, min(e.memo) AS memo
     FROM ledger_entries e JOIN accounts a ON a.id = e.account_id AND a.type = 'inventory'
     WHERE e.item_id IS NULL AND e.date <= ? GROUP BY e.account_id, e.source_type, e.source_id HAVING sum(e.debit - e.credit) <> 0 ORDER BY min(e.date), e.source_id`, date).toArray()
  return { date, groups, value: groups.reduce((sum, group) => sum + group.value, 0), ledger: groups.reduce((sum, group) => sum + group.ledger, 0), sources }
}

/**
 * Per inventory item over a period: the balance before it, what came in and went out (quantity and value), and the
 * balance at its end. Items without a balance or a movement in the period are left out.
 */
export function stockSummary(sql: SqlStorage, from: string, to: string): StockSummary {
  const rows = sql.exec<StockSummaryRow>(`SELECT i.id AS item_id, i.code, i.name, u.name AS unit_name,
      coalesce(${BALANCE_AT('qty_after', '<')}, 0) AS opening_qty, coalesce(${BALANCE_AT('value_after', '<')}, 0) AS opening_value,
      coalesce((SELECT sum(m.quantity) FROM stock_movements m WHERE m.item_id = i.id AND m.direction = 'in' AND m.date BETWEEN ? AND ?), 0) AS in_qty,
      coalesce((SELECT sum(m.total_cost) FROM stock_movements m WHERE m.item_id = i.id AND m.direction = 'in' AND m.date BETWEEN ? AND ?), 0) AS in_value,
      coalesce((SELECT sum(m.quantity) FROM stock_movements m WHERE m.item_id = i.id AND m.direction = 'out' AND m.date BETWEEN ? AND ?), 0) AS out_qty,
      coalesce((SELECT sum(m.total_cost) FROM stock_movements m WHERE m.item_id = i.id AND m.direction = 'out' AND m.date BETWEEN ? AND ?), 0) AS out_value,
      coalesce(${BALANCE_AT('qty_after', '<=')}, 0) AS closing_qty, coalesce(${BALANCE_AT('value_after', '<=')}, 0) AS closing_value
    FROM items i LEFT JOIN units u ON u.id = i.unit_id WHERE i.kind = 'inventory' ORDER BY i.name COLLATE NOCASE`,
  from, from, from, to, from, to, from, to, from, to, to, to).toArray()
  return { from, to, rows: rows.filter((row) => row.opening_qty !== 0 || row.opening_value !== 0 || row.in_qty !== 0 || row.in_value !== 0 || row.out_qty !== 0 || row.out_value !== 0 || row.closing_qty !== 0 || row.closing_value !== 0) }
}

/** The number a movement's document carries (an opening movement has none). */
const MOVEMENT_NUMBER = `CASE m.source_type
  WHEN 'bill' THEN (SELECT b.number FROM bills b WHERE b.id = m.source_id)
  WHEN 'vendor_credit' THEN (SELECT n.number FROM vendor_credits n WHERE n.id = m.source_id)
  WHEN 'invoice' THEN (SELECT v.number FROM invoices v WHERE v.id = m.source_id)
  WHEN 'sales_receipt' THEN (SELECT r.number FROM sales_receipts r WHERE r.id = m.source_id)
  WHEN 'credit_note' THEN (SELECT n.number FROM credit_notes n WHERE n.id = m.source_id)
  WHEN 'adjustment' THEN (SELECT a.number FROM inventory_adjustments a WHERE a.id = m.source_id)
END`

/** One item's movements in the engine's order, with the balance after each. `from` and `to` are optional; the newest `limit` rows are kept. Null when there is no such inventory item. */
export function itemMovements(sql: SqlStorage, itemId: number, from: string | null, to: string | null, limit = 500): ItemMovements | null {
  const item = sql.exec<ItemMovements['item']>(`SELECT i.id, i.code, i.name, u.name AS unit_name FROM items i LEFT JOIN units u ON u.id = i.unit_id WHERE i.id = ? AND i.kind = 'inventory'`, itemId).toArray()[0]
  if (!item) return null
  const low = from ?? '0000-00-00'
  const high = to ?? '9999-99-99'
  const opening = sql.exec<{ qty: number; value: number }>(`SELECT qty_after AS qty, value_after AS value FROM stock_movements WHERE item_id = ? AND date < ? ORDER BY date DESC, direction DESC, seq DESC LIMIT 1`, itemId, low).toArray()[0]
  const newest = sql.exec<ItemMovements['rows'][number]>(`SELECT m.id, m.date, m.source_type, m.source_id, ${MOVEMENT_NUMBER} AS number, m.direction, m.quantity, m.total_cost, m.qty_after, m.value_after
    FROM stock_movements m WHERE m.item_id = ? AND m.date BETWEEN ? AND ? ORDER BY m.date DESC, m.direction DESC, m.seq DESC LIMIT ?`, itemId, low, high, limit + 1).toArray()
  return { item, from, to, opening_qty: opening?.qty ?? 0, opening_value: opening?.value ?? 0, rows: newest.slice(0, limit).reverse(), truncated: newest.length > limit }
}
