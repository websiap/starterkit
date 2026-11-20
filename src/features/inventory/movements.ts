// Reads and writes `stock_movements` around the pure engine (ADR 0004). Runs inside the Db Durable Object, inside
// `posting(...)`: a refusal (LedgerError) rolls back everything a change wrote. Nothing else writes the table.
import { LedgerError } from '@/features/ledger/posting'
import { changeStart, planChange, RECOMPUTE_LIMIT, stockUnchanged, type Balance, type ChangePlan, type ItemInput, type NewMovement, type StoredMovement } from './engine'

type Row = {
  id: number; date: string; seq: number; direction: 'in' | 'out'; quantity: number; total_cost: number; given_cost: number
  cost_basis: StoredMovement['costBasis']; qty_after: number; value_after: number; source_type: string; source_id: number; source_line_id: number | null
}
const COLUMNS = 'id, date, seq, direction, quantity, total_cost, given_cost, cost_basis, qty_after, value_after, source_type, source_id, source_line_id'

const stored = (row: Row): StoredMovement => ({
  id: row.id, date: row.date, seq: row.seq, direction: row.direction, quantity: row.quantity, totalCost: row.total_cost, givenCost: row.given_cost, costBasis: row.cost_basis,
  qtyAfter: row.qty_after, valueAfter: row.value_after, sourceType: row.source_type, sourceId: row.source_id, sourceLineId: row.source_line_id,
})

/** What a source asks of one item: its stock lines now (none when the document no longer moves it). */
export type StockChange = { itemId: number; add: NewMovement[] }

/** The next free `seq`: the order of entry across all items. */
const nextSeq = (sql: SqlStorage) => sql.exec<{ n: number }>('SELECT coalesce(max(seq), 0) + 1 AS n FROM stock_movements').one().n

/** The rows of a source, optionally of one item. */
export const sourceMovements = (sql: SqlStorage, type: string, id: number, itemId?: number): StoredMovement[] =>
  sql.exec<Row & { item_id: number }>(`SELECT item_id, ${COLUMNS} FROM stock_movements WHERE source_type = ? AND source_id = ?${itemId === undefined ? '' : ' AND item_id = ?'} ORDER BY id`, type, id, ...(itemId === undefined ? [] : [itemId])).toArray().map(stored)

/** The items a source has rows for. */
const sourceItems = (sql: SqlStorage, type: string, id: number) => sql.exec<{ item_id: number }>('SELECT DISTINCT item_id FROM stock_movements WHERE source_type = ? AND source_id = ?', type, id).toArray().map((row) => row.item_id)

const balanceOf = (row: { qty_after: number; value_after: number } | undefined): Balance | null => (row ? { qty: row.qty_after, value: row.value_after } : null)

/** Loads what the engine needs for one item from `from` on. */
function loadItem(sql: SqlStorage, change: StockChange, type: string, id: number): ItemInput | null {
  const old = sourceMovements(sql, type, id, change.itemId)
  const from = changeStart(old, change.add)
  if (from === null) return null
  // Nothing to replay: the engine needs only the source's own rows, not the history after them.
  if (stockUnchanged(old, change.add)) return { itemId: change.itemId, from, before: { qty: 0, value: 0 }, lastPositive: null, existing: old, add: change.add }
  // Last movement before `from`, in the engine's order (date, inbound first, entry order).
  const last = (where: string) => sql.exec<{ qty_after: number; value_after: number }>(
    `SELECT qty_after, value_after FROM stock_movements WHERE item_id = ? AND date < ? ${where} ORDER BY date DESC, direction DESC, seq DESC LIMIT 1`, change.itemId, from).toArray()[0]
  const item = sql.exec<{ name: string; code: string | null }>('SELECT name, code FROM items WHERE id = ?', change.itemId).toArray()[0]
  return {
    itemId: change.itemId, label: item ? item.name : `Barang #${change.itemId}`, from,
    before: balanceOf(last('')) ?? { qty: 0, value: 0 }, lastPositive: balanceOf(last('AND qty_after > 0')),
    existing: sql.exec<Row>(`SELECT ${COLUMNS} FROM stock_movements WHERE item_id = ? AND date >= ?`, change.itemId, from).toArray().map(stored), add: change.add,
  }
}

/**
 * Replaces a source's stock lines across items: items it had rows for and no longer asks for are cleared. Refuses (a
 * LedgerError, 409) negative stock, a negative value, and a change that would replay more than `RECOMPUTE_LIMIT`
 * movements, before anything is written. Returns the plan, written. The caller posts the entries of the movements
 * whose `costChanged` is set (cost entries of sales and adjustments; none exist before the sales side).
 */
export function changeStock(sql: SqlStorage, source: { type: string; id: number }, changes: StockChange[]): ChangePlan {
  const asked = new Map(changes.map((change) => [change.itemId, change]))
  for (const itemId of sourceItems(sql, source.type, source.id)) if (!asked.has(itemId)) asked.set(itemId, { itemId, add: [] })

  // Count first, so a huge history is not loaded just to be refused.
  let heavy = 0
  for (const change of asked.values()) {
    const old = sourceMovements(sql, source.type, source.id, change.itemId)
    const from = changeStart(old, change.add)
    // An edit that leaves the item's stock lines as they are replays nothing, whatever follows them.
    if (from !== null && !stockUnchanged(old, change.add)) heavy += sql.exec<{ n: number }>('SELECT count(*) AS n FROM stock_movements WHERE item_id = ? AND date >= ?', change.itemId, from).one().n
  }
  if (heavy > RECOMPUTE_LIMIT) {
    throw new LedgerError(`Perubahan ini menghitung ulang ${heavy} gerakan stok, lebih dari batas ${RECOMPUTE_LIMIT}. Catat sebagai penyesuaian pada tanggal hari ini.`, 'date', 409)
  }

  const inputs: ItemInput[] = []
  for (const change of asked.values()) {
    const input = loadItem(sql, change, source.type, source.id)
    if (input) inputs.push(input)
  }
  const plan = planChange(inputs, source, nextSeq(sql))
  write(sql, plan)
  return plan
}

/** Writes a plan: deletes, then inserts and updates the rows whose status is not `same`, item by item. */
function write(sql: SqlStorage, plan: ChangePlan): void {
  for (const item of plan.items) {
    for (const id of item.deleteIds) sql.exec('DELETE FROM stock_movements WHERE id = ?', id)
    for (const m of item.movements) {
      if (m.status === 'same') continue
      if (m.id === null) {
        sql.exec(`INSERT INTO stock_movements (item_id, date, seq, direction, quantity, unit_cost, total_cost, given_cost, cost_basis, qty_after, value_after, source_type, source_id, source_line_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, item.itemId, m.date, m.seq, m.direction, m.quantity, m.unitCost, m.totalCost, m.givenCost, m.costBasis, m.qtyAfter, m.valueAfter, m.sourceType, m.sourceId, m.sourceLineId)
      } else {
        sql.exec(`UPDATE stock_movements SET date = ?, seq = ?, direction = ?, quantity = ?, unit_cost = ?, total_cost = ?, given_cost = ?, cost_basis = ?, qty_after = ?, value_after = ?, source_line_id = ? WHERE id = ?`,
          m.date, m.seq, m.direction, m.quantity, m.unitCost, m.totalCost, m.givenCost, m.costBasis, m.qtyAfter, m.valueAfter, m.sourceLineId, m.id)
      }
    }
  }
}
