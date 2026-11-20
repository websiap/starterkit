// What a bill and a vendor credit ask of stock (F7 S3): the lines that move goods, their cost, and the entries around
// them. Runs inside the Db Durable Object, inside `posting(...)`.
import type { DocumentEntryLine } from '@/features/ledger/document-entries'
import type { DocumentTotals } from '@/features/ledger/documents'
import { postEntries, unpostEntries, LedgerError, type PostEntry } from '@/features/ledger/posting'
import type { ResolvedLine } from '@/features/items/document-lines'
import type { ChangePlan, CostBasis, Direction } from './engine'
import { changeStock, sourceMovements } from './movements'
import { adjustmentAccount } from './server'

/** A line that moves goods: `cost` is its value before tax, after its share of the document discount. */
export type StockLine = { index: number; itemId: number; quantity: number; cost: number; discountShare: number }

/**
 * The lines of a document that move stock, with their cost: `nets[i] - discountShares[i]` (before tax, also when prices
 * include it). A share never takes a line below zero; what it cannot take stays with the discount account.
 */
export function stockLines(lines: readonly ResolvedLine[], totals: Pick<DocumentTotals, 'nets' | 'discountShares'>): StockLine[] {
  return lines.flatMap((line, index) => {
    if (!line.stock || line.itemId === null) return []
    const net = totals.nets[index]!
    const discountShare = Math.min(totals.discountShares[index]!, net)
    return [{ index, itemId: line.itemId, quantity: line.quantity, cost: net - discountShare, discountShare }]
  })
}

/** The document's lines as `documentEntries` takes them: a stock line carries its item, quantity, and discount share. */
export const entryLinesOf = (lines: readonly ResolvedLine[], stock: readonly StockLine[]): DocumentEntryLine[] =>
  lines.map((line, index) => {
    const moved = stock.find((s) => s.index === index)
    return { accountId: line.accountId, description: line.description, ...(moved ? { inventory: { itemId: moved.itemId, quantity: moved.quantity, discountShare: moved.discountShare } } : {}) }
  })

/** The `source_line_id` of a line: the id of its row in the document's line table (the rows are written again on every save). */
export const lineIdsOf = (sql: SqlStorage, table: string, key: string, docId: number): number[] =>
  sql.exec<{ id: number }>(`SELECT id FROM ${table} WHERE ${key} = ? ORDER BY line_no`, docId).toArray().map((row) => row.id)

/**
 * Sets the goods a document moves: inbound for a bill, outbound for a vendor credit, each at the cost the document
 * gives (`given`); sales and credit notes move goods at the average cost (`average`, their cost comes from the stock).
 * An empty list clears them (a draft, a deleted document). Refuses what would leave negative stock.
 */
export function moveDocumentStock(sql: SqlStorage, source: { type: string; id: number }, date: string, direction: Direction, stock: readonly StockLine[], lineIds: readonly number[], basis: CostBasis = 'given'): ChangePlan {
  const byItem = new Map<number, StockLine[]>()
  for (const line of stock) byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), line])
  const plan = changeStock(sql, source, [...byItem].map(([itemId, itemLines]) => ({
    itemId,
    add: itemLines.map((line) => ({ date, direction, quantity: line.quantity, givenCost: basis === 'given' ? line.cost : 0, costBasis: basis, sourceLineId: lineIds[line.index] ?? null })),
  })))
  afterChange(sql, plan, source)
  return plan
}

/** The cost entries each kind of sales document has: the type of their source. */
const COST_SOURCE: Record<string, string> = { invoice: 'cogs_invoice', sales_receipt: 'cogs_receipt', credit_note: 'cogs_credit_note' }

/**
 * What a change of stock leaves to do, in the same write: the cost entries of the sales documents (and credit notes)
 * whose movements were given a new cost, the document's own included, and the difference entries of the purchase
 * returns whose rows moved.
 */
export function afterChange(sql: SqlStorage, plan: ChangePlan, source: { type: string; id: number }): void {
  const credits = new Set<number>()
  const adjustments = new Set<number>()
  const costs = new Map<string, { type: string; id: number }>()
  const note = (type: string, id: number) => costs.set(`${type}:${id}`, { type, id })
  if (source.type === 'vendor_credit') credits.add(source.id)
  if (COST_SOURCE[source.type]) note(source.type, source.id)
  if (source.type === 'adjustment') adjustments.add(source.id)
  for (const item of plan.items) {
    for (const m of item.movements) {
      if (m.sourceType === 'vendor_credit' && m.status !== 'same') credits.add(m.sourceId)
      if (COST_SOURCE[m.sourceType] && m.costChanged) note(m.sourceType, m.sourceId)
      else if (m.sourceType === 'adjustment' && m.costChanged) adjustments.add(m.sourceId)
      // Anything else with an average cost has no entries to post again; a new kind of source must say how.
      else if (m.costBasis === 'average' && m.costChanged && !COST_SOURCE[m.sourceType]) throw new LedgerError('Perubahan ini mengubah harga pokok transaksi lain, yang belum bisa dihitung ulang.', undefined, 409)
    }
  }
  for (const id of credits) postReturnDifference(sql, id)
  for (const id of adjustments) postAdjustmentEntries(sql, id)
  for (const { type, id } of costs.values()) postCostEntries(sql, type, id)
}

/**
 * Posts the cost entries of a sales document, a sales receipt, or a credit note, from its stored movements: for goods
 * sold, the item's cost-of-goods-sold account is debited and its inventory account credited by the value that left; a
 * credit note takes goods back the other way. Each entry carries the item and the quantity. No rows removes the entries.
 */
export function postCostEntries(sql: SqlStorage, sourceType: string, id: number): void {
  const ref = { type: COST_SOURCE[sourceType]!, id }
  const rows = sql.exec<{ item_id: number; date: string; direction: 'in' | 'out'; quantity: number; total_cost: number; inventory_account_id: number; cogs_account_id: number }>(
    `SELECT m.item_id, m.date, m.direction, m.quantity, m.total_cost, i.inventory_account_id, i.cogs_account_id FROM stock_movements m JOIN items i ON i.id = m.item_id
     WHERE m.source_type = ? AND m.source_id = ? ORDER BY m.id`, sourceType, id).toArray()
  const entries: PostEntry[] = []
  const memo = sourceType === 'credit_note' ? 'Harga pokok retur penjualan' : 'Harga pokok penjualan'
  for (const row of rows) {
    if (row.total_cost === 0) continue
    const sold = row.direction === 'out'
    entries.push({ accountId: row.cogs_account_id, debit: sold ? row.total_cost : 0, credit: sold ? 0 : row.total_cost, itemId: row.item_id, quantity: row.quantity, memo })
    entries.push({ accountId: row.inventory_account_id, debit: sold ? 0 : row.total_cost, credit: sold ? row.total_cost : 0, itemId: row.item_id, quantity: row.quantity, memo })
  }
  if (entries.length === 0) return unpostEntries(sql, ref)
  const { base_currency } = sql.exec<{ base_currency: string }>('SELECT base_currency FROM ledger_books WHERE id = 1').one()
  postEntries(sql, { ...ref, date: rows.reduce((first, row) => (row.date < first ? row.date : first), rows[0]!.date), currency: base_currency, rate: '1' }, entries)
}

/**
 * Posts a vendor credit's `inventory_return_difference`: for each of its outbound rows that took less (or more) value
 * than the credit's line gave, because it emptied the stock, the inventory account is corrected against the
 * adjustment account. Nothing to correct removes the entries. Read from the stored rows, so a recompute can call it.
 */
export function postReturnDifference(sql: SqlStorage, vendorCreditId: number): void {
  const rows = sourceMovements(sql, 'vendor_credit', vendorCreditId).filter((m) => m.direction === 'out' && m.costBasis === 'given' && m.givenCost !== m.totalCost)
  const ref = { type: 'inventory_return_difference', id: vendorCreditId }
  if (rows.length === 0) return unpostEntries(sql, ref)
  const entries: PostEntry[] = []
  const adjustment = adjustmentAccount(sql)
  for (const row of sql.exec<{ item_id: number; id: number }>("SELECT item_id, id FROM stock_movements WHERE source_type = 'vendor_credit' AND source_id = ? ORDER BY id", vendorCreditId).toArray()) {
    const m = rows.find((r) => r.id === row.id)
    if (!m) continue
    const account = sql.exec<{ inventory_account_id: number }>('SELECT inventory_account_id FROM items WHERE id = ?', row.item_id).one().inventory_account_id
    const difference = m.givenCost - m.totalCost
    const memo = 'Selisih retur pembelian'
    entries.push(difference > 0
      ? { accountId: account, debit: difference, credit: 0, itemId: row.item_id, memo }
      : { accountId: account, debit: 0, credit: -difference, itemId: row.item_id, memo })
    entries.push(difference > 0 ? { accountId: adjustment, debit: 0, credit: difference, memo } : { accountId: adjustment, debit: -difference, credit: 0, memo })
  }
  const date = rows.reduce((first, m) => (m.date < first ? m.date : first), rows[0]!.date)
  const { base_currency } = sql.exec<{ base_currency: string }>('SELECT base_currency FROM ledger_books WHERE id = 1').one()
  postEntries(sql, { ...ref, date, currency: base_currency, rate: '1' }, entries)
}

/**
 * Posts an adjustment's journal from its stored movements: what a movement added to an item's value is debited to the
 * item's inventory account, what it took out credited, against the adjustment's account. No value moved removes it.
 * Called with every change of stock that re-costs one of its `average` movements.
 */
export function postAdjustmentEntries(sql: SqlStorage, id: number): void {
  const ref = { type: 'adjustment', id }
  const header = sql.exec<{ date: string; account_id: number; number: string }>('SELECT date, account_id, number FROM inventory_adjustments WHERE id = ?', id).toArray()[0]
  if (!header) return unpostEntries(sql, ref)
  const rows = sql.exec<{ item_id: number; direction: 'in' | 'out'; quantity: number; total_cost: number; inventory_account_id: number }>(
    `SELECT m.item_id, m.direction, m.quantity, m.total_cost, i.inventory_account_id FROM stock_movements m JOIN items i ON i.id = m.item_id
     WHERE m.source_type = 'adjustment' AND m.source_id = ? ORDER BY m.id`, id).toArray()
  const entries: PostEntry[] = []
  const memo = `Penyesuaian stok ${header.number}`
  for (const row of rows) {
    if (row.total_cost === 0) continue
    const up = row.direction === 'in'
    entries.push({ accountId: row.inventory_account_id, debit: up ? row.total_cost : 0, credit: up ? 0 : row.total_cost, itemId: row.item_id, quantity: row.quantity || null, memo })
    entries.push({ accountId: header.account_id, debit: up ? 0 : row.total_cost, credit: up ? row.total_cost : 0, memo })
  }
  if (entries.length === 0) return unpostEntries(sql, ref)
  const { base_currency } = sql.exec<{ base_currency: string }>('SELECT base_currency FROM ledger_books WHERE id = 1').one()
  postEntries(sql, { ...ref, date: header.date, currency: base_currency, rate: '1' }, entries)
}
