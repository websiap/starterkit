// Opening stock (F7 S2): each inventory item's quantity and value on the books start date, saved as one `given`
// movement of source `opening`. The opening journal is `ledger`'s: after the movements change it is posted again, and
// it reads the stock's value per item by SQL (`ledger/server.ts`, `repostOpening`).
import { accountType } from '@/features/ledger/account-types'
import { getBooks, openingBalances, openingVersion, repostOpening, saveOpeningBalances } from '@/features/ledger/server'
import { LedgerError } from '@/features/ledger/posting'
import { NOT_SET_UP } from '@/features/ledger/contract'
import type { OpeningSaved, OpeningSaveInput, OpeningStock, OpeningStockInput } from './contract'
import { afterChange } from './documents'
import { changeStock } from './movements'

const SOURCE = { type: 'opening', id: 0 }

export function openingStock(sql: SqlStorage): OpeningStock | null {
  const books = getBooks(sql)
  if (!books) return null
  const lines = sql.exec<OpeningStock['lines'][number]>(`SELECT m.item_id AS itemId, m.quantity, m.total_cost AS value, i.name, i.code, u.name AS unit_name, i.inventory_account_id AS account_id, a.code || ' ' || a.name AS account_name
    FROM stock_movements m JOIN items i ON i.id = m.item_id LEFT JOIN units u ON u.id = i.unit_id JOIN accounts a ON a.id = i.inventory_account_id
    WHERE m.source_type = 'opening' AND m.source_id = 0 ORDER BY i.name COLLATE NOCASE`).toArray()
  return { date: books.books_start_date, version: openingVersion(sql), lines }
}

/**
 * Replaces the opening stock with `input.lines` (an item left out has none) and posts the opening journal again.
 * Throws LedgerError; run inside `posting(...)`. A change after a long history replays it and may pass the limit.
 */
export function saveOpeningStock(sql: SqlStorage, userId: number, input: OpeningStockInput): OpeningStock {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  if (input.version !== openingVersion(sql)) throw new LedgerError('Saldo awal baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  const seen = new Set<number>()
  input.lines.forEach((line, index) => {
    const item = sql.exec<{ kind: string; active: number; inventory_account_id: number | null }>('SELECT kind, active, inventory_account_id FROM items WHERE id = ?', line.itemId).toArray()[0]
    if (!item) throw new LedgerError('Barang tidak ditemukan.', `lines.${index}.itemId`)
    if (item.kind !== 'inventory') throw new LedgerError('Hanya barang persediaan yang punya stok.', `lines.${index}.itemId`)
    if (seen.has(line.itemId)) throw new LedgerError('Barang ini muncul dua kali.', `lines.${index}.itemId`)
    seen.add(line.itemId)
    const had = sql.exec("SELECT 1 FROM stock_movements WHERE source_type = 'opening' AND source_id = 0 AND item_id = ?", line.itemId).toArray().length > 0
    if (!item.active && !had) throw new LedgerError('Barang itu nonaktif.', `lines.${index}.itemId`)
    const account = sql.exec<{ active: number; type: string }>('SELECT active, type FROM accounts WHERE id = ?', item.inventory_account_id).toArray()[0]
    if (!account || accountType(account.type)?.key !== 'inventory') throw new LedgerError('Akun persediaan barang ini tidak valid.', `lines.${index}.itemId`)
  })

  const plan = changeStock(sql, SOURCE, input.lines.map((line) => ({
    itemId: line.itemId,
    add: [{ date: books.books_start_date, direction: 'in' as const, quantity: line.quantity, givenCost: line.value, costBasis: 'given' as const, sourceLineId: null }],
  })))
  // Later sales whose cost moved have their cost entries posted again by `moveDocumentStock`; opening stock is not a document, so it asks `changeStock` and posts them itself.
  afterChange(sql, plan, SOURCE)
  repostOpening(sql, userId)
  return openingStock(sql)!
}

/** Runs `save`, naming its refusal's `lines.N` field `<name>.N` (the combined save has two lists). */
function renamed<T>(name: string, save: () => T): T {
  try { return save() } catch (error) {
    if (error instanceof LedgerError && error.field?.startsWith('lines')) throw new LedgerError(error.message, error.field.replace(/^lines/, name), error.status, error.confirm)
    throw error
  }
}

/**
 * The opening balance screen's save: the plain balances, then the stock under the journal's new version, both or
 * neither (a refusal of either throws, and `posting(...)` rolls back the other). A part that is null stays as it is.
 */
export function saveOpening(sql: SqlStorage, userId: number, input: OpeningSaveInput): OpeningSaved {
  if (!getBooks(sql)) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  if (input.version !== openingVersion(sql)) throw new LedgerError('Saldo awal baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  const balances = input.balances
  if (balances) renamed('balances', () => saveOpeningBalances(sql, userId, { version: input.version, lines: balances }))
  const stock = input.stock
  if (stock) renamed('stock', () => saveOpeningStock(sql, userId, { version: openingVersion(sql), lines: stock }))
  return { balances: openingBalances(sql)!, stock: openingStock(sql)! }
}
