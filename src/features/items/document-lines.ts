// What the documents with lines share below their headers, on the selling side (invoices, estimates, receipts, credit
// notes) and the buying side (bills, vendor credits, expenses): checking the lines against the master data, the tax
// accounts, the totals, and reading and writing the line tables. Runs inside the Db Durable Object. The items and tax
// rates are this plugin's, so the code lives here; `sales` and `purchases` give it their own line tables.
import { documentTotals, type DocLineInput, type DocumentBody, type DocumentLine, type DocumentTotals } from '@/features/ledger/documents'
import { LedgerError } from '@/features/ledger/posting'

/** Which side a document is on: what a line's item must be for (`sellable` or `purchasable`) and which tax account a rate posts to. */
export type Side = 'sell' | 'buy'

/** The line table of a document type and the column that points at its header. `restock`: the table has the "kembalikan ke stok" column (credit notes, vendor credits). */
export type LineTable = { table: string; key: string; restock?: true }

/** `stock`: the line moves stock (an inventory item, and for a credit, "kembalikan ke stok" on). */
export type ResolvedLine = DocLineInput & { taxRate: number; stock: boolean }

/**
 * Checks each line's item, account, and tax rate and gives the rate each line is saved with (hundredths of a percent).
 * An inactive item or tax rate is refused unless the document (`docId`) already has it.
 */
export function resolveLines(sql: SqlStorage, lines: readonly DocLineInput[], from: LineTable, docId: number | undefined, side: Side): ResolvedLine[] {
  const had = (column: 'item_id' | 'tax_rate_id' | 'account_id', value: number) => docId !== undefined && sql.exec(`SELECT 1 FROM ${from.table} WHERE ${from.key} = ? AND ${column} = ?`, docId, value).toArray().length > 0
  return lines.map((line, index) => {
    const at = `lines.${index}`
    let accountId = line.accountId
    let stock = false
    if (line.itemId !== null) {
      const item = sql.exec<{ active: number; usable: number; kind: string; inventory_account_id: number | null; cogs_account_id: number | null }>(
        `SELECT active, ${side === 'sell' ? 'sellable' : 'purchasable'} AS usable, kind, inventory_account_id, cogs_account_id FROM items WHERE id = ?`, line.itemId).toArray()[0]
      if (!item) throw new LedgerError('Barang tidak ditemukan.', `${at}.itemId`)
      if ((!item.active || !item.usable) && !had('item_id', line.itemId)) throw new LedgerError(side === 'sell' ? 'Barang itu nonaktif atau tidak dijual.' : 'Barang itu nonaktif atau tidak dibeli.', `${at}.itemId`)
      if (item.kind === 'inventory') {
        stock = !from.restock || line.restock !== false
        // Bought (or returned to the vendor) goods sit on the item's inventory account; a return that moves no goods credits its cost of goods sold.
        if (side === 'buy') accountId = (stock ? item.inventory_account_id : item.cogs_account_id) ?? accountId
      }
    }
    const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', accountId).toArray()[0]
    if (!account) throw new LedgerError('Akun tidak ditemukan.', `${at}.accountId`)
    // An inventory account belongs to the stock of inventory items bought; a document that already has the account on a line keeps it.
    if (account.type === 'inventory' && !had('account_id', accountId) && !(side === 'buy' && stock)) {
      throw new LedgerError('Akun persediaan hanya untuk barang persediaan. Pilih barangnya, atau pakai akun lain.', `${at}.accountId`)
    }
    let taxRate = 0
    if (line.taxRateId !== null) {
      const tax = sql.exec<{ rate: number; kind: string; active: number }>('SELECT rate, kind, active FROM tax_rates WHERE id = ?', line.taxRateId).toArray()[0]
      if (!tax) throw new LedgerError('Tarif pajak tidak ditemukan.', `${at}.taxRateId`)
      if (tax.kind === (side === 'sell' ? 'input' : 'output')) throw new LedgerError(side === 'sell' ? 'Tarif pajak itu hanya untuk pembelian.' : 'Tarif pajak itu hanya untuk penjualan.', `${at}.taxRateId`)
      if (!tax.active && !had('tax_rate_id', line.taxRateId)) throw new LedgerError('Tarif pajak itu nonaktif.', `${at}.taxRateId`)
      taxRate = tax.rate
    }
    return { ...line, accountId, taxRate, stock }
  })
}

/** Each charged rate's account and name: the tax rate's output account (selling) or input account (buying), else the system PPN Keluaran or PPN Masukan. One account per rate. */
export function taxAccountsOf(sql: SqlStorage, lines: readonly ResolvedLine[], side: Side): Map<number, { accountId: number; name: string }> {
  const system = sql.exec<{ id: number }>(`SELECT id FROM accounts WHERE system_key = '${side === 'sell' ? 'vat_out' : 'vat_in'}'`).one().id
  const result = new Map<number, { accountId: number; name: string }>()
  lines.forEach((line, index) => {
    if (line.taxRateId === null || line.taxRate === 0) return
    const tax = sql.exec<{ name: string; account_id: number | null }>(`SELECT name, ${side === 'sell' ? 'output_account_id' : 'input_account_id'} AS account_id FROM tax_rates WHERE id = ?`, line.taxRateId).one()
    const accountId = tax.account_id ?? system
    const known = result.get(line.taxRate)
    if (known && known.accountId !== accountId) throw new LedgerError('Tarif pajak dengan persentase yang sama harus memakai akun pajak yang sama.', `lines.${index}.taxRateId`)
    if (!known) result.set(line.taxRate, { accountId, name: tax.name })
  })
  return result
}

/** The totals of a form's lines, with the form's field named in a refusal. */
export function totalsOf(lines: readonly ResolvedLine[], body: Pick<DocumentBody, 'pricesIncludeTax' | 'discountKind' | 'discountValue' | 'adjustment'>): DocumentTotals {
  try {
    return documentTotals(lines, { inclusive: body.pricesIncludeTax, discountKind: body.discountKind, discountValue: body.discountValue, adjustment: body.adjustment })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    throw new LedgerError(error.message, /^Diskon/.test(error.message) ? 'discountValue' : /^(Total|Penyesuaian)/.test(error.message) ? 'adjustment' : 'lines')
  }
}

/** A refusal from posting names an entry; for an income entry, the form's field is that line's. */
export function lineFieldOf(error: unknown, lineOfEntry: readonly (number | null)[]) {
  if (!(error instanceof LedgerError) || !error.field) return error
  const match = /^entries\.(\d+)\.(.+)$/.exec(error.field)
  if (!match) return error
  const line = lineOfEntry[Number(match[1])]
  return line === null || line === undefined ? error : new LedgerError(error.message, `lines.${line}.${match[2]}`, error.status)
}

/** Replaces a document's lines. `totals.amounts` are each line's amount. */
export function writeLines(sql: SqlStorage, to: LineTable, docId: number, lines: readonly ResolvedLine[], totals: DocumentTotals): void {
  sql.exec(`DELETE FROM ${to.table} WHERE ${to.key} = ?`, docId)
  lines.forEach((line, index) => sql.exec(`INSERT INTO ${to.table} (${to.key}, line_no, item_id, description, account_id, quantity, unit_price, discount_rate, tax_rate_id, tax_rate, amount${to.restock ? ', restock' : ''})
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${to.restock ? ', ?' : ''})`, docId, index + 1, line.itemId, line.description, line.accountId, line.quantity, line.unitPrice, line.discountRate, line.taxRateId, line.taxRate, totals.amounts[index]!,
  ...(to.restock ? [line.restock === false ? 0 : 1] : [])))
}

/** A document's lines with their accounts, items, and tax names, in order. */
export function readLines(sql: SqlStorage, from: LineTable, docId: number): DocumentLine[] {
  const rows = sql.exec<Omit<DocumentLine, 'restock'> & { restock?: number }>(`SELECT l.line_no, l.item_id, it.name AS item_name, it.kind AS item_kind, l.description, l.account_id, a.code AS account_code, a.name AS account_name, l.quantity, l.unit_price,
      l.discount_rate, l.tax_rate_id, t.name AS tax_name, l.tax_rate, l.amount${from.restock ? ', l.restock' : ''}
    FROM ${from.table} l JOIN accounts a ON a.id = l.account_id LEFT JOIN items it ON it.id = l.item_id LEFT JOIN tax_rates t ON t.id = l.tax_rate_id
    WHERE l.${from.key} = ? ORDER BY l.line_no`, docId).toArray()
  return rows.map(({ restock, ...row }) => (from.restock ? { ...row, restock: restock === 1 } : row))
}

/** The totals block of a stored document, computed from its lines as saved. */
export function storedTotals(lines: readonly DocumentLine[], header: { prices_include_tax: boolean; discount_kind: DocumentBody['discountKind']; discount_value: number; adjustment: number }) {
  const { groups, netTotal, taxTotal, discountTotal, subtotal, total, adjustment } = documentTotals(
    lines.map((line) => ({ quantity: line.quantity, unitPrice: line.unit_price, discountRate: line.discount_rate, taxRate: line.tax_rate })),
    { inclusive: header.prices_include_tax, discountKind: header.discount_kind, discountValue: header.discount_value, adjustment: header.adjustment })
  return { groups, netTotal, taxTotal, discountTotal, subtotal, total, adjustment }
}
