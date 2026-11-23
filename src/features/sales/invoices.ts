// Invoices: the rules and SQL. Runs inside the Db Durable Object. A write that posts is one method with no `await`,
// run inside `posting(...)` (ledger/posting.ts) so a refusal rolls back the invoice, its lines, and its number too.
import { addDays } from '@/features/ledger/documents'
import { refuseDateAfterFirst, refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { NOT_SET_UP } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { todayIn } from '@/ui/period'
import { isDate } from '@/features/ledger/contract'
import type { Invoice, InvoiceCounts, InvoiceCredit, InvoiceInput, InvoicePayment, InvoiceStatus, InvoiceSummary, InvoiceWriteOff } from './contract'
import { claimEstimate, releaseEstimate } from './estimates'
import { documentEntries } from '@/features/ledger/document-entries'
import { lineIdsOf, moveDocumentStock, stockLines } from '@/features/inventory/documents'
import { INVOICE_LINES, resolveLines, taxAccountsOf } from './lines'
import { lineFieldOf, readLines, storedTotals, totalsOf, writeLines } from '@/features/items/document-lines'
import { salesAccount } from './server'

/** The status of a posted invoice: paid when nothing is left (a total of zero counts), partial when something was settled. */
export const invoiceStatus = (total: number, settled: number): Exclude<InvoiceStatus, 'draft'> => (settled >= total ? 'paid' : settled === 0 ? 'unpaid' : 'partial')

/** What settles an invoice: payments, credit notes applied to it, and write-offs. Each is a column of `invoices`. */
export type SettledColumn = 'paid_total' | 'credited_total' | 'written_off_total'

/**
 * Adds `delta` to one of an invoice's settled totals and brings its status up to date. The caller has checked that the
 * settled total stays within the invoice's total. The invoice's version goes up, so an edit form that was open for it
 * is refused and reloaded (its limits changed).
 */
export function adjustInvoiceSettled(sql: SqlStorage, invoiceId: number, column: SettledColumn, delta: number): void {
  const invoice = sql.exec<{ total: number; paid_total: number; credited_total: number; written_off_total: number }>('SELECT total, paid_total, credited_total, written_off_total FROM invoices WHERE id = ?', invoiceId).one()
  const next = { ...invoice, [column]: invoice[column] + delta }
  sql.exec(`UPDATE invoices SET ${column} = ?, status = ?, version = version + 1 WHERE id = ?`, next[column], invoiceStatus(next.total, next.paid_total + next.credited_total + next.written_off_total), invoiceId)
}

const BALANCE = '(i.total - i.paid_total - i.credited_total - i.written_off_total)'

/** The list is read from a view of the invoices with their balance and whether they are overdue today. */
const summaryQuery = (today: string) => `(SELECT i.id, i.number, i.contact_id, c.display_name AS contact_name, i.date, i.due_date, i.reference, i.total, i.written_off_total,
    ${BALANCE} AS balance, (SELECT count(DISTINCT a.payment_id) FROM payment_received_allocations a WHERE a.invoice_id = i.id) AS payment_count, i.status, CASE WHEN i.status IN ('unpaid', 'partial') AND i.due_date < '${today}' THEN 1 ELSE 0 END AS overdue, i.sent_at
  FROM invoices i JOIN contacts c ON c.id = i.contact_id)`

const INVOICE_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', due: 'due_date', total: 'total', balance: 'balance', payments: 'payment_count', contact: 'contact_name COLLATE NOCASE' },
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

type HeaderRow = Omit<Invoice, 'lines' | 'payments' | 'credits' | 'write_offs' | 'totals' | 'overdue' | 'prices_include_tax' | 'shared' | 'payment_count'> & { overdue: number; prices_include_tax: number; shared: number }

export function getInvoice(sql: SqlStorage, id: number): Invoice | null {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const header = sql.exec<HeaderRow>(`SELECT i.id, i.number, i.contact_id, c.display_name AS contact_name, i.date, i.due_date, i.reference, i.total, ${BALANCE} AS balance, i.status,
      CASE WHEN i.status IN ('unpaid', 'partial') AND i.due_date < ? THEN 1 ELSE 0 END AS overdue, i.sent_at, i.currency_code, i.exchange_rate, i.notes, i.terms,
      i.prices_include_tax, i.discount_kind, i.discount_value, i.subtotal, i.discount_total, i.adjustment, i.tax_total, i.paid_total, i.credited_total, i.written_off_total,
      i.viewed_at, i.share_token IS NOT NULL AS shared, i.estimate_id, e.number AS estimate_number, i.version, i.created_at, cu.username AS created_by_name, i.updated_at, uu.username AS updated_by_name
    FROM invoices i JOIN contacts c ON c.id = i.contact_id LEFT JOIN estimates e ON e.id = i.estimate_id LEFT JOIN users cu ON cu.id = i.created_by LEFT JOIN users uu ON uu.id = i.updated_by WHERE i.id = ?`, today, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, INVOICE_LINES, id)
  const payments = sql.exec<InvoicePayment>(`SELECT p.id AS payment_id, p.number, p.date, a.amount FROM payment_received_allocations a JOIN payments_received p ON p.id = a.payment_id
    WHERE a.invoice_id = ? ORDER BY p.date DESC, p.id DESC`, id).toArray()
  const credits = sql.exec<InvoiceCredit>(`SELECT n.id AS credit_note_id, n.number, a.date, a.amount FROM credit_note_allocations a JOIN credit_notes n ON n.id = a.credit_note_id
    WHERE a.invoice_id = ? ORDER BY a.date DESC, a.id DESC`, id).toArray()
  const write_offs = sql.exec<InvoiceWriteOff>(`SELECT w.id, w.date, w.account_id, a.code || ' ' || a.name AS account_name, w.amount, w.memo FROM invoice_write_offs w JOIN accounts a ON a.id = w.account_id
    WHERE w.invoice_id = ? ORDER BY w.date, w.id`, id).toArray()
  return { ...header, payment_count: payments.length, overdue: header.overdue === 1, shared: header.shared === 1, prices_include_tax: header.prices_include_tax === 1, lines, payments, credits, write_offs,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number; date: string; status: InvoiceStatus; paid_total: number; credited_total: number; written_off_total: number; version: number }
const storedInvoice = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, status, paid_total, credited_total, written_off_total, version FROM invoices WHERE id = ?', id).toArray()[0]
const settledOf = (stored: Stored) => stored.paid_total + stored.credited_total + stored.written_off_total
const missing = () => new LedgerError('Faktur tidak ditemukan.', undefined, 404)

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
  if (stored?.written_off_total) refuseDateAfterFirst(sql, 'invoice_write_offs', 'invoice_id', stored.id, input.date, 'Tanggal faktur tidak boleh setelah penghapusannya')

  const contact = sql.exec<{ kind: string; active: number; payment_terms_days: number }>('SELECT kind, active, payment_terms_days FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'customer') throw new LedgerError('Pelanggan tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pelanggan itu nonaktif.', 'contactId')
  const dueDate = input.dueDate ?? addDays(input.date, contact.payment_terms_days)
  if (dueDate < input.date) throw new LedgerError('Tanggal jatuh tempo tidak boleh sebelum tanggal faktur.', 'dueDate')

  const lines = resolveLines(sql, input.lines, INVOICE_LINES, stored?.id)
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines)
  const settled = stored ? settledOf(stored) : 0
  if (stored && settled > 0) {
    if (stored.contact_id !== input.contactId) throw new LedgerError('Pelanggan tidak bisa diganti: faktur ini sudah punya pembayaran, kredit, atau penghapusan.', 'contactId')
    if (input.status === 'draft') throw new LedgerError('Faktur yang sudah punya pembayaran, kredit, atau penghapusan tidak bisa dijadikan draf.', 'status')
    if (totals.total < settled) throw new LedgerError(`Total faktur tidak boleh kurang dari yang sudah dibayar, dikreditkan, dan dihapus (${settled}).`, 'adjustment')
  }

  const markConverted = !stored && input.estimateId !== undefined ? claimEstimate(sql, input.estimateId, input.contactId) : undefined
  const number = claimNumber(sql, 'invoice', 'invoices', input.number, stored ?? null)
  const status: InvoiceStatus = input.status === 'draft' ? 'draft' : invoiceStatus(totals.total, settled)
  const header = [number, input.contactId, input.date, dueDate, books.base_currency, input.reference, input.notes, input.terms, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total, status] as const
  const invoiceId = stored
    ? (sql.exec(`UPDATE invoices SET number = ?, contact_id = ?, date = ?, due_date = ?, currency_code = ?, reference = ?, notes = ?, terms = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, status = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO invoices (number, contact_id, date, due_date, currency_code, reference, notes, terms, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, status, exchange_rate, estimate_id, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?, ?) RETURNING id`, ...header, input.estimateId ?? null, userId, userId).one().id
  writeLines(sql, INVOICE_LINES, invoiceId, lines, totals)
  markConverted?.(invoiceId)

  const source = { type: 'invoice', id: invoiceId }
  // Goods sold leave stock at their average cost, which posts as the invoice's cost entries (a draft moves none).
  moveDocumentStock(sql, source, input.date, 'out', input.status === 'posted' ? stockLines(lines, totals) : [], lineIdsOf(sql, INVOICE_LINES.table, INVOICE_LINES.key, invoiceId), 'average')
  if (input.status === 'posted') {
    const receivable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'receivable'").one().id
    const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
    const entries = documentEntries({ label: 'Faktur', number, contactId: input.contactId, totals, lines, taxAccounts,
      accounts: { debit: receivable, discount: totals.discountTotal > 0 ? salesAccount(sql, 'discount') : null, rounding } })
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
  moveDocumentStock(sql, { type: 'invoice', id }, stored.date, 'out', [], [], 'average')
  unpostEntries(sql, { type: 'invoice', id })
  releaseEstimate(sql, id)
  sql.exec('DELETE FROM invoice_lines WHERE invoice_id = ?', id)
  sql.exec('DELETE FROM invoices WHERE id = ?', id)
  return { deleted: true }
}
