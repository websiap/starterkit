// Bills: the rules and SQL. Runs inside the Db Durable Object. A write that posts is one method with no `await`,
// run inside `posting(...)` (ledger/posting.ts) so a refusal rolls back the bill, its lines, and its number too.
import { addDays } from '@/features/ledger/documents'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { isDate, NOT_SET_UP } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { lineFieldOf, readLines, resolveLines, storedTotals, taxAccountsOf, totalsOf, writeLines, type LineTable } from '@/features/items/document-lines'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { todayIn } from '@/ui/period'
import type { Bill, BillCounts, BillCredit, BillInput, BillPayment, BillStatus, BillSummary } from './contract'
import { discountToPost } from '@/features/ledger/document-entries'
import { entryLinesOf, lineIdsOf, moveDocumentStock, stockLines } from '@/features/inventory/documents'
import { billEntries } from './purchase-entries'
import { discountAccount } from './server'

export const BILL_LINES: LineTable = { table: 'bill_lines', key: 'bill_id' }

/** The status of a posted bill: paid when nothing is left (a total of zero counts), partial when something was settled. */
export const billStatus = (total: number, settled: number): Exclude<BillStatus, 'draft'> => (settled >= total ? 'paid' : settled === 0 ? 'unpaid' : 'partial')

/** What settles a bill: payments made and vendor credits applied to it. Each is a column of `bills`. */
export type SettledColumn = 'paid_total' | 'credited_total'

/**
 * Adds `delta` to one of a bill's settled totals and brings its status up to date. The caller has checked that the
 * settled total stays within the bill's total. The bill's version goes up, so an edit form that was open for it is
 * refused and reloaded (its limits changed).
 */
export function adjustBillSettled(sql: SqlStorage, billId: number, column: SettledColumn, delta: number): void {
  const bill = sql.exec<{ total: number; paid_total: number; credited_total: number }>('SELECT total, paid_total, credited_total FROM bills WHERE id = ?', billId).one()
  const next = { ...bill, [column]: bill[column] + delta }
  sql.exec(`UPDATE bills SET ${column} = ?, status = ?, version = version + 1 WHERE id = ?`, next[column], billStatus(next.total, next.paid_total + next.credited_total), billId)
}

const BALANCE = '(b.total - b.paid_total - b.credited_total)'

/** The list is read from a view of the bills with their balance and whether they are overdue today. */
const summaryQuery = (today: string) => `(SELECT b.id, b.number, b.contact_id, c.display_name AS contact_name, b.vendor_reference, b.date, b.due_date, b.total,
    ${BALANCE} AS balance, (SELECT count(DISTINCT a.payment_id) FROM payment_made_allocations a WHERE a.bill_id = b.id) AS payment_count, b.status, CASE WHEN b.status IN ('unpaid', 'partial') AND b.due_date < '${today}' THEN 1 ELSE 0 END AS overdue
  FROM bills b JOIN contacts c ON c.id = b.contact_id)`

const BILL_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || vendor_reference",
  sort: { date: 'date', number: 'number', due: 'due_date', total: 'total', balance: 'balance', payments: 'payment_count', contact: 'contact_name COLLATE NOCASE', reference: 'vendor_reference COLLATE NOCASE' },
  defaultSort: '-date',
  facets: {
    status: { column: 'status', values: { draft: 'draft', unpaid: 'unpaid', partial: 'partial', paid: 'paid' } },
    due: { column: 'overdue', values: { overdue: 1 } },
  },
}

type SummaryRow = Omit<BillSummary, 'overdue'> & { overdue: number }

/** Bills, one page: `?q=&status=&due=&from=&to=&sort=&page=&size=`; `contactId` limits it to one vendor. `from` and `to` bound the bill date. */
export function listBills(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<BillSummary> {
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
  const page = listPage<SummaryRow>(sql, summaryQuery(todayIn(books.timezone)), '*', BILL_LIST, parseListQuery(params, BILL_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
  return { total: page.total, items: page.items.map((row) => ({ ...row, overdue: row.overdue === 1 })) }
}

/** How many bills are in each tab of the list, and what is open and overdue (balances), over all bills. */
export function billCounts(sql: SqlStorage): BillCounts {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const open = "b.status IN ('unpaid', 'partial')"
  return sql.exec<BillCounts>(`SELECT count(*) AS "all", coalesce(sum(b.status = 'draft'), 0) AS draft, coalesce(sum(${open}), 0) AS open,
      coalesce(sum(${open} AND b.due_date < ?), 0) AS overdue, coalesce(sum(b.status = 'paid'), 0) AS paid,
      coalesce(sum(CASE WHEN ${open} THEN ${BALANCE} END), 0) AS openBalance, coalesce(sum(CASE WHEN ${open} AND b.due_date < ? THEN ${BALANCE} END), 0) AS overdueBalance
    FROM bills b`, today, today).one()
}

type HeaderRow = Omit<Bill, 'lines' | 'payments' | 'credits' | 'totals' | 'overdue' | 'prices_include_tax' | 'payment_count'> & { overdue: number; prices_include_tax: number }

export function getBill(sql: SqlStorage, id: number): Bill | null {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const header = sql.exec<HeaderRow>(`SELECT b.id, b.number, b.contact_id, c.display_name AS contact_name, b.vendor_reference, b.date, b.due_date, b.total, ${BALANCE} AS balance, b.status,
      CASE WHEN b.status IN ('unpaid', 'partial') AND b.due_date < ? THEN 1 ELSE 0 END AS overdue, b.currency_code, b.exchange_rate, b.notes,
      b.prices_include_tax, b.discount_kind, b.discount_value, b.subtotal, b.discount_total, b.adjustment, b.tax_total, b.paid_total, b.credited_total,
      b.version, b.created_at, cu.username AS created_by_name, b.updated_at, uu.username AS updated_by_name
    FROM bills b JOIN contacts c ON c.id = b.contact_id LEFT JOIN users cu ON cu.id = b.created_by LEFT JOIN users uu ON uu.id = b.updated_by WHERE b.id = ?`, today, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, BILL_LINES, id)
  const payments = sql.exec<BillPayment>(`SELECT p.id AS payment_id, p.number, p.date, a.amount FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id
    WHERE a.bill_id = ? ORDER BY p.date DESC, p.id DESC`, id).toArray()
  const credits = sql.exec<BillCredit>(`SELECT n.id AS vendor_credit_id, n.number, a.date, a.amount FROM vendor_credit_allocations a JOIN vendor_credits n ON n.id = a.vendor_credit_id
    WHERE a.bill_id = ? ORDER BY a.date DESC, a.id DESC`, id).toArray()
  return { ...header, payment_count: payments.length, overdue: header.overdue === 1, prices_include_tax: header.prices_include_tax === 1, lines, payments, credits,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number; date: string; status: BillStatus; paid_total: number; credited_total: number; version: number }
const storedBill = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, status, paid_total, credited_total, version FROM bills WHERE id = ?', id).toArray()[0]
const settledOf = (stored: Stored) => stored.paid_total + stored.credited_total
const missing = () => new LedgerError('Tagihan tidak ditemukan.', undefined, 404)

/**
 * Creates (`id` undefined) or updates a bill, as a draft (no entries) or posted (entries written in the same write).
 * Throws LedgerError; run it inside `posting(...)`. Refuses a stale version, a locked date, a vendor that is not an
 * active vendor, a total below what was already paid or credited, and a change of vendor or a draft for a bill that
 * already has either. Asks for confirmation (409 with `confirm`) when the vendor's invoice number is already on
 * another bill of that vendor.
 */
export function saveBill(sql: SqlStorage, userId: number, input: BillInput, id?: number): { bill: Bill } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedBill(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Tagihan ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Tagihan')

  const contact = sql.exec<{ kind: string; active: number; payment_terms_days: number }>('SELECT kind, active, payment_terms_days FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'vendor') throw new LedgerError('Pemasok tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pemasok itu nonaktif.', 'contactId')
  const dueDate = input.dueDate ?? addDays(input.date, contact.payment_terms_days)
  if (dueDate < input.date) throw new LedgerError('Tanggal jatuh tempo tidak boleh sebelum tanggal tagihan.', 'dueDate')

  const lines = resolveLines(sql, input.lines, BILL_LINES, stored?.id, 'buy')
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines, 'buy')
  const settled = stored ? settledOf(stored) : 0
  if (stored && settled > 0) {
    if (stored.contact_id !== input.contactId) throw new LedgerError('Pemasok tidak bisa diganti: tagihan ini sudah punya pembayaran atau kredit.', 'contactId')
    if (input.status === 'draft') throw new LedgerError('Tagihan yang sudah punya pembayaran atau kredit tidak bisa dijadikan draf.', 'status')
    if (totals.total < settled) throw new LedgerError(`Total tagihan tidak boleh kurang dari yang sudah dibayar dan dikreditkan (${settled}).`, 'adjustment')
  }

  if (input.vendorReference && !input.confirmDuplicate) {
    const twin = sql.exec<{ number: string }>('SELECT number FROM bills WHERE contact_id = ? AND vendor_reference = ? COLLATE NOCASE AND id IS NOT ? LIMIT 1', input.contactId, input.vendorReference, stored?.id ?? null).toArray()[0]
    if (twin) throw new LedgerError(`Pemasok ini sudah punya tagihan dengan nomor faktur ${input.vendorReference} (${twin.number}). Tetap simpan?`, 'vendorReference', 409, true)
  }

  const number = claimNumber(sql, 'bill', 'bills', input.number, stored ?? null)
  const status: BillStatus = input.status === 'draft' ? 'draft' : billStatus(totals.total, settled)
  const header = [number, input.contactId, input.vendorReference, input.date, dueDate, books.base_currency, input.notes, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total, status] as const
  const billId = stored
    ? (sql.exec(`UPDATE bills SET number = ?, contact_id = ?, vendor_reference = ?, date = ?, due_date = ?, currency_code = ?, notes = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, status = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO bills (number, contact_id, vendor_reference, date, due_date, currency_code, notes, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, status, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, BILL_LINES, billId, lines, totals)

  const source = { type: 'bill', id: billId }
  // Goods bought come into stock at the line's cost (a draft moves none; saving one clears what a posted bill had moved).
  const stock = input.status === 'posted' ? stockLines(lines, totals) : []
  moveDocumentStock(sql, source, input.date, 'in', stock, lineIdsOf(sql, BILL_LINES.table, BILL_LINES.key, billId))
  if (input.status === 'posted') {
    const payable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'payable'").one().id
    const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
    const entryLines = entryLinesOf(lines, stock)
    const entries = billEntries({ number, contactId: input.contactId, totals, lines: entryLines, taxAccounts,
      accounts: { debit: payable, discount: discountToPost(totals, entryLines) > 0 ? discountAccount(sql) : null, rounding } })
    try {
      postEntries(sql, { ...source, date: input.date, currency: books.base_currency, rate: '1' }, entries)
    } catch (error) { throw lineFieldOf(error, entries.map((entry) => entry.line)) }
  } else unpostEntries(sql, source)
  return { bill: getBill(sql, billId)! }
}

/** Deletes a bill, its lines, and its entries. Refused (LedgerError) when it is locked or has payments or credits. */
export function deleteBill(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedBill(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Tagihan')
  if (settledOf(stored) > 0) throw new LedgerError('Tagihan ini sudah punya pembayaran atau kredit. Hapus itu terlebih dahulu.', undefined, 409)
  moveDocumentStock(sql, { type: 'bill', id }, stored.date, 'in', [], [])
  unpostEntries(sql, { type: 'bill', id })
  sql.exec('DELETE FROM bill_lines WHERE bill_id = ?', id)
  sql.exec('DELETE FROM bills WHERE id = ?', id)
  return { deleted: true }
}
