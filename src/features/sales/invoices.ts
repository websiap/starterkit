// Invoices: the rules and SQL. Runs inside the Db Durable Object. A write that posts is one method with no `await`,
// run inside `posting(...)` (ledger/posting.ts) so a refusal rolls back the invoice, its lines, and its number too.
import { addDays, documentTotals, type DocLineInput, type DocumentTotals } from '@/features/ledger/documents'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { NOT_SET_UP } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { todayIn } from '@/ui/period'
import { isDate } from '@/features/ledger/contract'
import type { Invoice, InvoiceCounts, InvoiceInput, InvoiceLine, InvoicePayment, InvoiceStatus, InvoiceSummary } from './contract'
import { invoiceEntries } from './invoice-entries'
import { salesAccount } from './server'

/** The status of a posted invoice: paid when nothing is left (a total of zero counts), partial when something was settled. */
export const invoiceStatus = (total: number, settled: number): Exclude<InvoiceStatus, 'draft'> => (settled >= total ? 'paid' : settled === 0 ? 'unpaid' : 'partial')

const BALANCE = '(i.total - i.paid_total - i.credited_total - i.written_off_total)'

/** The list is read from a view of the invoices with their balance and whether they are overdue today. */
const summaryQuery = (today: string) => `(SELECT i.id, i.number, i.contact_id, c.display_name AS contact_name, i.date, i.due_date, i.reference, i.total,
    ${BALANCE} AS balance, i.status, CASE WHEN i.status IN ('unpaid', 'partial') AND i.due_date < '${today}' THEN 1 ELSE 0 END AS overdue, i.sent_at
  FROM invoices i JOIN contacts c ON c.id = i.contact_id)`

const INVOICE_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', due: 'due_date', total: 'total', balance: 'balance', contact: 'contact_name COLLATE NOCASE' },
  defaultSort: '-date',
  facets: {
    status: { column: 'status', values: { draft: 'draft', unpaid: 'unpaid', partial: 'partial', paid: 'paid' } },
    due: { column: 'overdue', values: { overdue: 1 } },
  },
}

type SummaryRow = Omit<InvoiceSummary, 'overdue'> & { overdue: number }

/** Invoices, one page: `?q=&status=&due=&from=&to=&sort=&page=&size=`; `contactId` limits it to one customer. `from` and `to` bound the invoice date. */
export function listInvoices(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<InvoiceSummary> {
  const books = getBooks(sql)
  if (!books) return { items: [], total: 0 }
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (contactId !== null) { where.push('contact_id = ?'); values.push(contactId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  const page = listPage<SummaryRow>(sql, summaryQuery(todayIn(books.timezone)), '*', INVOICE_LIST, parseListQuery(params, INVOICE_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
  return { total: page.total, items: page.items.map((row) => ({ ...row, overdue: row.overdue === 1 })) }
}

/** How many invoices are in each tab of the list, and what is open and overdue (balances), over all invoices. */
export function invoiceCounts(sql: SqlStorage): InvoiceCounts {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const open = "i.status IN ('unpaid', 'partial')"
  return sql.exec<InvoiceCounts>(`SELECT count(*) AS "all", coalesce(sum(i.status = 'draft'), 0) AS draft, coalesce(sum(${open}), 0) AS open,
      coalesce(sum(${open} AND i.due_date < ?), 0) AS overdue, coalesce(sum(i.status = 'paid'), 0) AS paid,
      coalesce(sum(CASE WHEN ${open} THEN ${BALANCE} END), 0) AS openBalance, coalesce(sum(CASE WHEN ${open} AND i.due_date < ? THEN ${BALANCE} END), 0) AS overdueBalance
    FROM invoices i`, today, today).one()
}

type HeaderRow = Omit<Invoice, 'lines' | 'payments' | 'totals' | 'overdue' | 'prices_include_tax'> & { overdue: number; prices_include_tax: number }

export function getInvoice(sql: SqlStorage, id: number): Invoice | null {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const header = sql.exec<HeaderRow>(`SELECT i.id, i.number, i.contact_id, c.display_name AS contact_name, i.date, i.due_date, i.reference, i.total, ${BALANCE} AS balance, i.status,
      CASE WHEN i.status IN ('unpaid', 'partial') AND i.due_date < ? THEN 1 ELSE 0 END AS overdue, i.sent_at, i.currency_code, i.exchange_rate, i.notes, i.terms,
      i.prices_include_tax, i.discount_kind, i.discount_value, i.subtotal, i.discount_total, i.adjustment, i.tax_total, i.paid_total, i.credited_total, i.written_off_total,
      i.estimate_id, i.version, i.created_at, cu.username AS created_by_name, i.updated_at, uu.username AS updated_by_name
    FROM invoices i JOIN contacts c ON c.id = i.contact_id LEFT JOIN users cu ON cu.id = i.created_by LEFT JOIN users uu ON uu.id = i.updated_by WHERE i.id = ?`, today, id).toArray()[0]
  if (!header) return null
  const lines = sql.exec<InvoiceLine>(`SELECT l.line_no, l.item_id, it.name AS item_name, l.description, l.account_id, a.code AS account_code, a.name AS account_name, l.quantity, l.unit_price,
      l.discount_rate, l.tax_rate_id, t.name AS tax_name, l.tax_rate, l.amount
    FROM invoice_lines l JOIN accounts a ON a.id = l.account_id LEFT JOIN items it ON it.id = l.item_id LEFT JOIN tax_rates t ON t.id = l.tax_rate_id
    WHERE l.invoice_id = ? ORDER BY l.line_no`, id).toArray()
  const payments = sql.exec<InvoicePayment>(`SELECT p.id AS payment_id, p.number, p.date, a.amount FROM payment_received_allocations a JOIN payments_received p ON p.id = a.payment_id
    WHERE a.invoice_id = ? ORDER BY p.date DESC, p.id DESC`, id).toArray()
  const totals = documentTotals(lines.map((line) => ({ quantity: line.quantity, unitPrice: line.unit_price, discountRate: line.discount_rate, taxRate: line.tax_rate })),
    { inclusive: header.prices_include_tax === 1, discountKind: header.discount_kind, discountValue: header.discount_value, adjustment: header.adjustment })
  const { groups, netTotal, taxTotal, discountTotal, subtotal, total, adjustment } = totals
  return { ...header, overdue: header.overdue === 1, prices_include_tax: header.prices_include_tax === 1, lines, payments, totals: { groups, netTotal, taxTotal, discountTotal, subtotal, total, adjustment } }
}

type Stored = { id: number; number: string; contact_id: number; date: string; status: InvoiceStatus; paid_total: number; credited_total: number; written_off_total: number; version: number }
const storedInvoice = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, status, paid_total, credited_total, written_off_total, version FROM invoices WHERE id = ?', id).toArray()[0]
const settledOf = (stored: Stored) => stored.paid_total + stored.credited_total + stored.written_off_total
const missing = () => new LedgerError('Faktur tidak ditemukan.', undefined, 404)

type ResolvedLine = DocLineInput & { taxRate: number }

/** Checks each line's item, account, and tax rate and gives the rate each line is saved with (hundredths of a percent). */
function resolveLines(sql: SqlStorage, input: InvoiceInput, stored: Stored | undefined): ResolvedLine[] {
  const had = (column: 'item_id' | 'tax_rate_id', value: number) => !!stored && sql.exec(`SELECT 1 FROM invoice_lines WHERE invoice_id = ? AND ${column} = ?`, stored.id, value).toArray().length > 0
  return input.lines.map((line, index) => {
    const at = `lines.${index}`
    if (!sql.exec('SELECT 1 FROM accounts WHERE id = ?', line.accountId).toArray().length) throw new LedgerError('Akun tidak ditemukan.', `${at}.accountId`)
    if (line.itemId !== null) {
      const item = sql.exec<{ active: number; sellable: number }>('SELECT active, sellable FROM items WHERE id = ?', line.itemId).toArray()[0]
      if (!item) throw new LedgerError('Barang tidak ditemukan.', `${at}.itemId`)
      if ((!item.active || !item.sellable) && !had('item_id', line.itemId)) throw new LedgerError('Barang itu nonaktif atau tidak dijual.', `${at}.itemId`)
    }
    let taxRate = 0
    if (line.taxRateId !== null) {
      const tax = sql.exec<{ rate: number; kind: string; active: number }>('SELECT rate, kind, active FROM tax_rates WHERE id = ?', line.taxRateId).toArray()[0]
      if (!tax) throw new LedgerError('Tarif pajak tidak ditemukan.', `${at}.taxRateId`)
      if (tax.kind === 'input') throw new LedgerError('Tarif pajak itu hanya untuk pembelian.', `${at}.taxRateId`)
      if (!tax.active && !had('tax_rate_id', line.taxRateId)) throw new LedgerError('Tarif pajak itu nonaktif.', `${at}.taxRateId`)
      taxRate = tax.rate
    }
    return { ...line, taxRate }
  })
}

/** Each charged rate's account and name: the tax rate's output account, else the system PPN Keluaran. One account per rate. */
function taxAccountsOf(sql: SqlStorage, lines: readonly ResolvedLine[]): Map<number, { accountId: number; name: string }> {
  const vatOut = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'vat_out'").one().id
  const result = new Map<number, { accountId: number; name: string }>()
  lines.forEach((line, index) => {
    if (line.taxRateId === null || line.taxRate === 0) return
    const tax = sql.exec<{ name: string; output_account_id: number | null }>('SELECT name, output_account_id FROM tax_rates WHERE id = ?', line.taxRateId).one()
    const accountId = tax.output_account_id ?? vatOut
    const known = result.get(line.taxRate)
    if (known && known.accountId !== accountId) throw new LedgerError('Tarif pajak dengan persentase yang sama harus memakai akun pajak yang sama.', `lines.${index}.taxRateId`)
    if (!known) result.set(line.taxRate, { accountId, name: tax.name })
  })
  return result
}

function totalsOf(lines: readonly ResolvedLine[], input: InvoiceInput): DocumentTotals {
  try {
    return documentTotals(lines, { inclusive: input.pricesIncludeTax, discountKind: input.discountKind, discountValue: input.discountValue, adjustment: input.adjustment })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    throw new LedgerError(error.message, /^Diskon/.test(error.message) ? 'discountValue' : /^(Total|Penyesuaian)/.test(error.message) ? 'adjustment' : 'lines')
  }
}

/** A refusal from posting names an entry; for an income entry, the form's field is that line's. */
function lineFieldOf(error: unknown, lineOfEntry: readonly (number | null)[]) {
  if (!(error instanceof LedgerError) || !error.field) return error
  const match = /^entries\.(\d+)\.(.+)$/.exec(error.field)
  if (!match) return error
  const line = lineOfEntry[Number(match[1])]
  return line === null || line === undefined ? error : new LedgerError(error.message, `lines.${line}.${match[2]}`, error.status)
}

/**
 * Creates (`id` undefined) or updates an invoice, as a draft (no entries) or posted (entries written in the same
 * write). Throws LedgerError; run it inside `posting(...)`. Refuses a stale version, a locked date, a customer that is
 * not an active customer, a total below what was already paid, credited, or written off, and a change of customer or
 * a draft for an invoice that already has any of those.
 */
export function saveInvoice(sql: SqlStorage, userId: number, input: InvoiceInput, id?: number): { invoice: Invoice } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedInvoice(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Faktur ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Faktur')

  const contact = sql.exec<{ kind: string; active: number; payment_terms_days: number }>('SELECT kind, active, payment_terms_days FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'customer') throw new LedgerError('Pelanggan tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pelanggan itu nonaktif.', 'contactId')
  const dueDate = input.dueDate ?? addDays(input.date, contact.payment_terms_days)
  if (dueDate < input.date) throw new LedgerError('Tanggal jatuh tempo tidak boleh sebelum tanggal faktur.', 'dueDate')

  const lines = resolveLines(sql, input, stored)
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines)
  const settled = stored ? settledOf(stored) : 0
  if (stored && settled > 0) {
    if (stored.contact_id !== input.contactId) throw new LedgerError('Pelanggan tidak bisa diganti: faktur ini sudah punya pembayaran, kredit, atau penghapusan.', 'contactId')
    if (input.status === 'draft') throw new LedgerError('Faktur yang sudah punya pembayaran, kredit, atau penghapusan tidak bisa dijadikan draf.', 'status')
    if (totals.total < settled) throw new LedgerError(`Total faktur tidak boleh kurang dari yang sudah dibayar, dikreditkan, dan dihapus (${settled}).`, 'adjustment')
  }

  const number = claimNumber(sql, 'invoice', 'invoices', input.number, stored ?? null)
  const status: InvoiceStatus = input.status === 'draft' ? 'draft' : invoiceStatus(totals.total, settled)
  const header = [number, input.contactId, input.date, dueDate, books.base_currency, input.reference, input.notes, input.terms, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total, status] as const
  const invoiceId = stored
    ? (sql.exec(`UPDATE invoices SET number = ?, contact_id = ?, date = ?, due_date = ?, currency_code = ?, reference = ?, notes = ?, terms = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, status = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO invoices (number, contact_id, date, due_date, currency_code, reference, notes, terms, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, status, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  sql.exec('DELETE FROM invoice_lines WHERE invoice_id = ?', invoiceId)
  lines.forEach((line, index) => sql.exec(`INSERT INTO invoice_lines (invoice_id, line_no, item_id, description, account_id, quantity, unit_price, discount_rate, tax_rate_id, tax_rate, amount)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, invoiceId, index + 1, line.itemId, line.description, line.accountId, line.quantity, line.unitPrice, line.discountRate, line.taxRateId, line.taxRate, totals.amounts[index]!))

  const source = { type: 'invoice', id: invoiceId }
  if (input.status === 'posted') {
    const receivable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'receivable'").one().id
    const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
    const entries = invoiceEntries({ number, contactId: input.contactId, totals, lines, taxAccounts,
      accounts: { receivable, discount: totals.discountTotal > 0 ? salesAccount(sql, 'discount') : null, rounding } })
    try {
      postEntries(sql, { ...source, date: input.date, currency: books.base_currency, rate: '1' }, entries)
    } catch (error) { throw lineFieldOf(error, entries.map((entry) => entry.line)) }
  } else unpostEntries(sql, source)
  return { invoice: getInvoice(sql, invoiceId)! }
}

/** Deletes an invoice, its lines, and its entries. Refused (LedgerError) when it is locked or has payments, credits, or write-offs. */
export function deleteInvoice(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedInvoice(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Faktur')
  if (settledOf(stored) > 0) throw new LedgerError('Faktur ini sudah punya pembayaran, kredit, atau penghapusan. Hapus itu terlebih dahulu.', undefined, 409)
  unpostEntries(sql, { type: 'invoice', id })
  sql.exec('DELETE FROM invoice_lines WHERE invoice_id = ?', id)
  sql.exec('DELETE FROM invoices WHERE id = ?', id)
  return { deleted: true }
}
