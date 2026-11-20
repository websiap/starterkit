// What a bill and a vendor credit ask of stock (F7 S3): the lines that move goods, their cost, and the entries around
// them. Runs inside the Db Durable Object, inside `posting(...)`.
import type { DocumentEntryLine } from '@/features/ledger/document-entries'
import type { DocumentTotals } from '@/features/ledger/documents'
import { postEntries, unpostEntries, LedgerError, type PostEntry } from '@/features/ledger/posting'
import type { ResolvedLine } from '@/features/items/document-lines'
import type { ChangePlan, Direction } from './engine'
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
 * gives (`given`). An empty list clears them (a draft, a deleted document). Refuses what would leave negative stock.
 */
export function moveDocumentStock(sql: SqlStorage, source: { type: string; id: number }, date: string, direction: Direction, stock: readonly StockLine[], lineIds: readonly number[]): ChangePlan {
  const byItem = new Map<number, StockLine[]>()
  for (const line of stock) byItem.set(line.itemId, [...(byItem.get(line.itemId) ?? []), line])
  const plan = changeStock(sql, source, [...byItem].map(([itemId, itemLines]) => ({
    itemId,
    add: itemLines.map((line) => ({ date, direction, quantity: line.quantity, givenCost: line.cost, costBasis: 'given' as const, sourceLineId: lineIds[line.index] ?? null })),
  })))
  afterChange(sql, plan, source)
  return plan
}

/**
 * What a change of stock leaves to do: the difference entries of purchase returns whose rows moved, and (from the sales
 * side on) the cost entries of the `average` movements it re-costed.
 */
function afterChange(sql: SqlStorage, plan: ChangePlan, source: { type: string; id: number }): void {
  const credits = new Set<number>()
  if (source.type === 'vendor_credit') credits.add(source.id)
  for (const item of plan.items) {
    for (const m of item.movements) {
      if (m.costChanged && m.costBasis === 'average' && !(m.sourceType === source.type && m.sourceId === source.id)) {
        throw new LedgerError('Perubahan ini mengubah harga pokok transaksi lain, yang belum bisa dihitung ulang.', undefined, 409)
      }
      if (m.sourceType === 'vendor_credit' && m.status !== 'same') credits.add(m.sourceId)
    }
  }
  for (const id of credits) postReturnDifference(sql, id)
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
