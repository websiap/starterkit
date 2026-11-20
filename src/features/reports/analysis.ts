// Sales and purchases analysis and the tax summary (F6 S4). Runs inside the Durable Object. The documents' lines are
// read from their own tables and priced again with `documentTotals`, the function that posted them, so the amounts
// are the ones the ledger holds (a document counts only while it has entries: a draft has none).
import { documentTotals, splitProportional } from '@/features/ledger/documents'
import { NOT_SET_UP, type Refusal, type ReportPeriod } from '@/features/ledger/contract'
import type { AnalysisSide, ContactAnalysis, ItemAnalysis, TaxDocument, TaxSummary } from './contract'

type Kind = { type: string; table: string; lines: string; key: string; /** −1: reverses the sale or purchase. */ sign: 1 | -1; /** False: the document has no document discount and no adjustment (an expense). */ discounts?: false }
const KINDS: Record<AnalysisSide, Kind[]> = {
  sales: [
    { type: 'invoice', table: 'invoices', lines: 'invoice_lines', key: 'invoice_id', sign: 1 },
    { type: 'sales_receipt', table: 'sales_receipts', lines: 'sales_receipt_lines', key: 'receipt_id', sign: 1 },
    { type: 'credit_note', table: 'credit_notes', lines: 'credit_note_lines', key: 'credit_note_id', sign: -1 },
  ],
  purchases: [
    { type: 'bill', table: 'bills', lines: 'bill_lines', key: 'bill_id', sign: 1 },
    { type: 'expense', table: 'expenses', lines: 'expense_lines', key: 'expense_id', sign: 1, discounts: false },
    { type: 'vendor_credit', table: 'vendor_credits', lines: 'vendor_credit_lines', key: 'vendor_credit_id', sign: -1 },
  ],
}

type Fact = { kind: Kind; id: number; number: string; date: string; contactId: number | null; itemId: number | null; quantity: number; amount: number }
type DocFact = { kind: Kind; id: number; number: string; date: string; contactId: number | null; groups: { rate: number; base: number; tax: number }[] }

const booksReady = (sql: SqlStorage) => sql.exec('SELECT 1 FROM ledger_books WHERE id = 1').toArray().length > 0
const POSTED = (kind: Kind) => `EXISTS (SELECT 1 FROM ledger_entries e WHERE e.source_type = '${kind.type}' AND e.source_id = d.id)`

/** Every posted document of the side dated in the period, with each line's amount (before PPN, after the document discount, signed). */
function collect(sql: SqlStorage, side: AnalysisSide, period: ReportPeriod): { lines: Fact[]; docs: DocFact[] } {
  const lines: Fact[] = []
  const docs: DocFact[] = []
  for (const kind of KINDS[side]) {
    const headers = sql.exec<{ id: number; number: string; date: string; contact_id: number | null; prices_include_tax: number; discount_kind: 'percent' | 'amount'; discount_value: number; adjustment: number }>(
      `SELECT d.id, d.number, d.date, d.contact_id, d.prices_include_tax, ${kind.discounts === false ? `'percent' AS discount_kind, 0 AS discount_value, 0 AS adjustment` : 'd.discount_kind, d.discount_value, d.adjustment'} FROM ${kind.table} d
      WHERE d.date BETWEEN ? AND ? AND ${POSTED(kind)} ORDER BY d.date, d.id`, period.from, period.to).toArray()
    const rows = sql.exec<{ doc_id: number; item_id: number | null; quantity: number; unit_price: number; discount_rate: number; tax_rate: number }>(
      `SELECT l.${kind.key} AS doc_id, l.item_id, l.quantity, l.unit_price, l.discount_rate, l.tax_rate FROM ${kind.lines} l
      JOIN ${kind.table} d ON d.id = l.${kind.key} WHERE d.date BETWEEN ? AND ? AND ${POSTED(kind)} ORDER BY l.${kind.key}, l.line_no`, period.from, period.to).toArray()
    const byDoc = new Map<number, typeof rows>()
    for (const row of rows) byDoc.set(row.doc_id, [...(byDoc.get(row.doc_id) ?? []), row])
    for (const header of headers) {
      const own = byDoc.get(header.id) ?? []
      const totals = documentTotals(own.map((row) => ({ quantity: row.quantity, unitPrice: row.unit_price, discountRate: row.discount_rate, taxRate: row.tax_rate })),
        { inclusive: header.prices_include_tax === 1, discountKind: header.discount_kind, discountValue: header.discount_value, adjustment: header.adjustment })
      // The document discount comes off the lines in proportion to what each earned.
      const discount = totals.discountTotal > 0 && totals.nets.some((net) => net > 0) ? splitProportional(totals.discountTotal, totals.nets) : totals.nets.map(() => 0)
      own.forEach((row, index) => lines.push({
        kind, id: header.id, number: header.number, date: header.date, contactId: header.contact_id, itemId: row.item_id,
        quantity: kind.sign * row.quantity, amount: kind.sign * (totals.nets[index]! - discount[index]!),
      }))
      docs.push({ kind, id: header.id, number: header.number, date: header.date, contactId: header.contact_id, groups: totals.groups.map((group) => ({ rate: group.rate, base: kind.sign * group.base, tax: kind.sign * group.tax })) })
    }
  }
  return { lines, docs }
}

/** Customers (sales) or vendors (purchases) by what they bought or sold, biggest first. */
export function analysisByContact(sql: SqlStorage, side: AnalysisSide, period: ReportPeriod): ContactAnalysis | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const { lines } = collect(sql, side, period)
  const names = new Map(sql.exec<{ id: number; display_name: string }>('SELECT id, display_name FROM contacts').toArray().map((row) => [row.id, row.display_name]))
  const groups = new Map<number | null, { amount: number; documents: Set<string> }>()
  for (const line of lines) {
    const group = groups.get(line.contactId) ?? { amount: 0, documents: new Set<string>() }
    group.amount += line.amount
    if (line.kind.sign === 1) group.documents.add(`${line.kind.type}:${line.id}`)
    groups.set(line.contactId, group)
  }
  const none = side === 'sales' ? 'Tanpa pelanggan' : 'Tanpa pemasok'
  const rows = [...groups].map(([contactId, group]) => ({ contactId, name: contactId === null ? none : names.get(contactId) ?? none, documents: group.documents.size, amount: group.amount }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
  return { ...period, side, rows, total: rows.reduce((sum, row) => sum + row.amount, 0) }
}

/** Items by quantity and amount, biggest first; lines with no item are one row, "Tanpa barang". */
export function analysisByItem(sql: SqlStorage, side: AnalysisSide, period: ReportPeriod): ItemAnalysis | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const { lines } = collect(sql, side, period)
  const items = new Map(sql.exec<{ id: number; code: string | null; name: string; unit: string | null }>(
    'SELECT i.id, i.code, i.name, u.name AS unit FROM items i LEFT JOIN units u ON u.id = i.unit_id').toArray().map((row) => [row.id, row]))
  const groups = new Map<number | null, { quantity: number; amount: number }>()
  for (const line of lines) {
    const group = groups.get(line.itemId) ?? { quantity: 0, amount: 0 }
    group.quantity += line.quantity
    group.amount += line.amount
    groups.set(line.itemId, group)
  }
  const rows = [...groups].map(([itemId, group]) => {
    const item = itemId === null ? undefined : items.get(itemId)
    return {
      itemId, code: item?.code ?? null, name: item?.name ?? 'Tanpa barang', unit: item?.unit ?? null, quantity: group.quantity, amount: group.amount,
      // Quantity is in thousandths, so the price of one unit is amount × 1000 ÷ quantity.
      average: group.quantity === 0 ? null : Math.round((group.amount * 1000) / group.quantity),
    }
  }).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
  return { ...period, side, rows, total: rows.reduce((sum, row) => sum + row.amount, 0) }
}

const ids = (rows: { id: number | null }[]) => rows.flatMap((row) => row.id === null ? [] : [row.id])

/** What the ledger holds on the PPN accounts for the documents of one side in the period: credits less debits for output, debits less credits for input. */
function ledgerTax(sql: SqlStorage, direction: 'output' | 'input', period: ReportPeriod): number {
  const side = direction === 'output' ? 'sales' : 'purchases'
  const column = direction === 'output' ? 'output_account_id' : 'input_account_id'
  const accounts = [...new Set([
    ...ids(sql.exec<{ id: number }>(`SELECT id FROM accounts WHERE system_key = '${direction === 'output' ? 'vat_out' : 'vat_in'}'`).toArray()),
    ...ids(sql.exec<{ id: number }>(`SELECT DISTINCT ${column} AS id FROM tax_rates WHERE ${column} IS NOT NULL`).toArray()),
  ])]
  if (accounts.length === 0) return 0
  const types = KINDS[side].map((kind) => `'${kind.type}'`).join(', ')
  const row = sql.exec<{ amount: number }>(`SELECT coalesce(sum(${direction === 'output' ? 'credit - debit' : 'debit - credit'}), 0) AS amount FROM ledger_entries
    WHERE account_id IN (${accounts.join(', ')}) AND source_type IN (${types}) AND date BETWEEN ? AND ?`, period.from, period.to).one()
  return row.amount
}

/** PPN by rate, with the documents behind each number and a check against the ledger. Deposits to the tax office are not part of it. */
export function taxSummary(sql: SqlStorage, period: ReportPeriod): TaxSummary | Refusal {
  if (!booksReady(sql)) return NOT_SET_UP
  const names = new Map(sql.exec<{ id: number; display_name: string }>('SELECT id, display_name FROM contacts').toArray().map((row) => [row.id, row.display_name]))
  const documents: TaxDocument[] = []
  for (const side of ['sales', 'purchases'] as const) {
    for (const doc of collect(sql, side, period).docs) {
      for (const group of doc.groups) {
        documents.push({
          rate: group.rate, direction: side === 'sales' ? 'output' : 'input', source_type: doc.kind.type, source_id: doc.id, number: doc.number, date: doc.date,
          party: doc.contactId === null ? '' : names.get(doc.contactId) ?? '', base: group.base, tax: group.tax,
        })
      }
    }
  }
  documents.sort((a, b) => a.rate - b.rate || a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const rateNames = new Map<number, string>()
  for (const row of sql.exec<{ name: string; rate: number }>('SELECT name, rate FROM tax_rates WHERE rate > 0 ORDER BY id DESC').toArray()) rateNames.set(row.rate, row.name)
  const byRate = new Map<number, TaxSummary['rows'][number]>()
  for (const doc of documents) {
    const row = byRate.get(doc.rate) ?? { rate: doc.rate, name: rateNames.get(doc.rate) ?? `PPN ${doc.rate / 100}%`, outputBase: 0, outputTax: 0, inputBase: 0, inputTax: 0, net: 0 }
    if (doc.direction === 'output') { row.outputBase += doc.base; row.outputTax += doc.tax } else { row.inputBase += doc.base; row.inputTax += doc.tax }
    row.net = row.outputTax - row.inputTax
    byRate.set(doc.rate, row)
  }
  const rows = [...byRate.values()].sort((a, b) => a.rate - b.rate)
  const totals = rows.reduce((sum, row) => ({ outputBase: sum.outputBase + row.outputBase, outputTax: sum.outputTax + row.outputTax, inputBase: sum.inputBase + row.inputBase, inputTax: sum.inputTax + row.inputTax, net: sum.net + row.net }),
    { outputBase: 0, outputTax: 0, inputBase: 0, inputTax: 0, net: 0 })
  const ledgerOutput = ledgerTax(sql, 'output', period)
  const ledgerInput = ledgerTax(sql, 'input', period)
  return { ...period, rows, documents, totals, ledgerOutput, ledgerInput, differenceOutput: totals.outputTax - ledgerOutput, differenceInput: totals.inputTax - ledgerInput }
}
