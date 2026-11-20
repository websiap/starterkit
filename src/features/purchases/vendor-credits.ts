// Vendor credits: the rules and SQL. Runs inside the Db Durable Object. A vendor credit is posted at once (no drafts): it puts
// costs, tax, and discount back and debits the vendor's payable. What is left of it (`balance`) can be applied to
// the vendor's bills or opening balance (this moves no money, only the balances of the bills, so it posts
// nothing) and what is still left can be refunded in cash or bank (a refund is its own entry).
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP, isDate } from '@/features/ledger/contract'
import { refuseDateAfterFirst, refuseDocumentDates, refuseLockedAllocations, refuseRefundBefore } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { todayIn } from '@/ui/period'
import type { BillAllocationInput, VendorCredit, VendorCreditAllocation, VendorCreditInput, VendorCreditRefund, VendorCreditSummary, CreditOpenBills, VendorRefundInput } from './contract'
import { adjustBillSettled } from './bills'
import { lineFieldOf, readLines, resolveLines, storedTotals, taxAccountsOf, totalsOf, writeLines, type LineTable } from '@/features/items/document-lines'
import { openingOpen } from './payments'
import { discountToPost } from '@/features/ledger/document-entries'
import { entryLinesOf, lineIdsOf, moveDocumentStock, stockLines } from '@/features/inventory/documents'
import { vendorCreditEntries, vendorRefundEntries } from './purchase-entries'
import { discountAccount } from './server'

export const VENDOR_CREDIT_LINES: LineTable = { table: 'vendor_credit_lines', key: 'vendor_credit_id', restock: true }

const missing = () => new LedgerError('Nota kredit pemasok tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT n.id, n.number, n.contact_id, c.display_name AS contact_name, n.date, n.reference, n.total, n.applied_total, n.refunded_total,
    n.total - n.applied_total - n.refunded_total AS balance, CASE WHEN n.total - n.applied_total - n.refunded_total > 0 THEN 'open' ELSE 'closed' END AS state
  FROM vendor_credits n JOIN contacts c ON c.id = n.contact_id)`

const CREDIT_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', total: 'total', balance: 'balance' },
  defaultSort: '-date',
  facets: { status: { column: 'state', values: { open: 'open', closed: 'closed' } } },
}

type SummaryRow = VendorCreditSummary & { state: string }

/** Credit notes, one page: `?q=&status=open|closed&from=&to=&sort=&page=&size=`; `contactId` limits it to one vendor. `open` is the ones with something left. */
export function listVendorCredits(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<VendorCreditSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (contactId !== null) { where.push('contact_id = ?'); values.push(contactId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  const page = listPage<SummaryRow>(sql, SUMMARY, '*', CREDIT_LIST, parseListQuery(params, CREDIT_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
  return { total: page.total, items: page.items.map(({ state: _state, ...row }) => row) }
}

type HeaderRow = Omit<VendorCredit, 'lines' | 'totals' | 'allocations' | 'refunds' | 'prices_include_tax'> & { prices_include_tax: number; state?: string }

export function getVendorCredit(sql: SqlStorage, id: number): VendorCredit | null {
  const header = sql.exec<HeaderRow>(`SELECT s.id, s.number, s.contact_id, s.contact_name, s.date, s.reference, s.total, s.applied_total, s.refunded_total, s.balance,
      n.currency_code, n.exchange_rate, n.notes, n.prices_include_tax, n.discount_kind, n.discount_value, n.subtotal, n.discount_total, n.adjustment, n.tax_total,
      n.version, n.created_at, cu.username AS created_by_name, n.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN vendor_credits n ON n.id = s.id LEFT JOIN users cu ON cu.id = n.created_by LEFT JOIN users uu ON uu.id = n.updated_by WHERE s.id = ?`, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, VENDOR_CREDIT_LINES, id)
  const allocations = sql.exec<VendorCreditAllocation>(`SELECT a.bill_id, i.number AS bill_number, a.amount, a.date FROM vendor_credit_allocations a LEFT JOIN bills i ON i.id = a.bill_id
    WHERE a.vendor_credit_id = ? ORDER BY a.bill_id IS NOT NULL, i.date, a.id`, id).toArray()
  const refunds = sql.exec<VendorCreditRefund>(`SELECT r.id, r.date, r.account_id, a.code || ' ' || a.name AS account_name, r.amount, r.reference FROM vendor_credit_refunds r JOIN accounts a ON a.id = r.account_id
    WHERE r.vendor_credit_id = ? ORDER BY r.date, r.id`, id).toArray()
  return { ...header, prices_include_tax: header.prices_include_tax === 1, lines, allocations, refunds,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number; date: string; total: number; applied_total: number; refunded_total: number; version: number }
const storedCredit = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, total, applied_total, refunded_total, version FROM vendor_credits WHERE id = ?', id).toArray()[0]

/**
 * Creates (`id` undefined) or updates a credit note, posting its entries in the same write. Throws LedgerError; run inside
 * `posting(...)`. Refuses a stale version, a locked date, a vendor that is not an active vendor, a total below what
 * was applied and refunded, and a change of vendor once any of it was applied or refunded.
 */
export function saveVendorCredit(sql: SqlStorage, userId: number, input: VendorCreditInput, id?: number): { vendorCredit: VendorCredit } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedCredit(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Nota kredit ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Nota kredit pemasok')
  if (stored) refuseDateAfterFirst(sql, 'vendor_credit_refunds', 'vendor_credit_id', stored.id, input.date, 'Tanggal nota kredit tidak boleh setelah pengembaliannya')

  const contact = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'vendor') throw new LedgerError('Pemasok tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pemasok itu nonaktif.', 'contactId')

  const lines = resolveLines(sql, input.lines, VENDOR_CREDIT_LINES, stored?.id, 'buy')
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines, 'buy')
  const used = stored ? stored.applied_total + stored.refunded_total : 0
  if (stored && used > 0) {
    if (stored.contact_id !== input.contactId) throw new LedgerError('Pemasok tidak bisa diganti: nota kredit ini sudah diterapkan atau dikembalikan.', 'contactId')
    if (totals.total < used) throw new LedgerError(`Total nota kredit tidak boleh kurang dari yang sudah diterapkan dan dikembalikan (${used}).`, 'adjustment')
  }

  const number = claimNumber(sql, 'vendor_credit', 'vendor_credits', input.number, stored ?? null)
  const header = [number, input.contactId, input.date, books.base_currency, input.reference, input.notes, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total] as const
  const creditId = stored
    ? (sql.exec(`UPDATE vendor_credits SET number = ?, contact_id = ?, date = ?, currency_code = ?, reference = ?, notes = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO vendor_credits (number, contact_id, date, currency_code, reference, notes, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, VENDOR_CREDIT_LINES, creditId, lines, totals)

  // Goods sent back leave stock at the value the line credits; a line with "kembalikan ke stok" off moves none.
  const stock = stockLines(lines, totals)
  moveDocumentStock(sql, { type: 'vendor_credit', id: creditId }, input.date, 'out', stock, lineIdsOf(sql, VENDOR_CREDIT_LINES.table, VENDOR_CREDIT_LINES.key, creditId))
  const payable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'payable'").one().id
  const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
  const entryLines = entryLinesOf(lines, stock)
  const entries = vendorCreditEntries({ number, contactId: input.contactId, totals, lines: entryLines, taxAccounts,
    accounts: { debit: payable, discount: discountToPost(totals, entryLines) > 0 ? discountAccount(sql) : null, rounding } })
  try {
    postEntries(sql, { type: 'vendor_credit', id: creditId, date: input.date, currency: books.base_currency, rate: '1' }, entries)
  } catch (error) { throw lineFieldOf(error, entries.map((entry) => entry.line)) }
  return { vendorCredit: getVendorCredit(sql, creditId)! }
}

/** Deletes a credit note, its lines, and its entries. Refused (LedgerError) while any of it is applied or refunded, and when its date is locked. */
export function deleteVendorCredit(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedCredit(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Nota kredit pemasok')
  if (stored.applied_total > 0 || stored.refunded_total > 0) throw new LedgerError('Nota kredit ini sudah diterapkan atau dikembalikan. Lepas penerapannya dan hapus pengembaliannya terlebih dahulu.', undefined, 409)
  moveDocumentStock(sql, { type: 'vendor_credit', id }, stored.date, 'out', [], [])
  unpostEntries(sql, { type: 'vendor_credit', id })
  sql.exec('DELETE FROM vendor_credit_lines WHERE vendor_credit_id = ?', id)
  sql.exec('DELETE FROM vendor_credits WHERE id = ?', id)
  return { deleted: true }
}

/** What a credit note can be applied to now: the vendor's open bills and opening balance (its own allocations count as available). */
export function creditOpenBills(sql: SqlStorage, id: number): CreditOpenBills | null {
  const stored = storedCredit(sql, id)
  if (!stored) return null
  const settled = '(i.paid_total + i.credited_total)'
  const bills = sql.exec<CreditOpenBills['bills'][number]>(`SELECT i.id, i.number, i.date, i.due_date, i.total, i.total - ${settled} + coalesce(a.amount, 0) AS available, coalesce(a.amount, 0) AS allocated
    FROM bills i LEFT JOIN vendor_credit_allocations a ON a.bill_id = i.id AND a.vendor_credit_id = ?
    WHERE i.contact_id = ? AND i.status != 'draft' AND (i.total - ${settled} > 0 OR a.amount IS NOT NULL) ORDER BY i.due_date, i.date, i.id`, id, stored.contact_id).toArray()
  const own = sql.exec<{ n: number }>('SELECT coalesce(sum(amount), 0) AS n FROM vendor_credit_allocations WHERE vendor_credit_id = ? AND bill_id IS NULL', id).one().n
  return { bills, opening: { available: openingOpen(sql, stored.contact_id, { vendorCredit: id }), allocated: own }, limit: stored.total - stored.refunded_total }
}

/**
 * Sets how a credit note is applied: the old allocations are taken back off the bills, then the new ones are checked
 * and applied (an empty list takes everything back). Posts nothing. Throws LedgerError; run inside `posting(...)`. Refuses
 * a duplicate target, a draft or another vendor's bill, an amount above an bill's balance (or the opening balance still
 * open), and a total above what is left of the credit note after its refunds.
 */
export function applyVendorCredit(sql: SqlStorage, id: number, allocations: readonly BillAllocationInput[], version?: number): { vendorCredit: VendorCredit } {
  const books = getBooks(sql)
  const stored = storedCredit(sql, id)
  if (!books || !stored) throw missing()
  if (version !== undefined && version !== stored.version) throw new LedgerError('Nota kredit ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  const today = todayIn(books.timezone)
  const seen = new Set<number | null>()
  allocations.forEach((allocation, index) => {
    if (seen.has(allocation.billId)) throw new LedgerError(allocation.billId === null ? 'Saldo awal muncul dua kali.' : 'Tagihan ini muncul dua kali.', `allocations.${index}.billId`)
    seen.add(allocation.billId)
  })
  const applied = allocations.reduce((sum, allocation) => sum + allocation.amount, 0)
  const limit = stored.total - stored.refunded_total
  if (applied > limit) throw new LedgerError(`Penerapan (${applied}) melebihi sisa nota kredit (${limit}).`, 'allocations')

  const old = new Map(sql.exec<{ bill_id: number | null; amount: number; date: string }>('SELECT bill_id, amount, date FROM vendor_credit_allocations WHERE vendor_credit_id = ?', id).toArray().map((row) => [row.bill_id, row]))
  refuseLockedAllocations(books, today, old, allocations.map((allocation) => ({ key: allocation.billId, amount: allocation.amount })),
    (target) => target === null ? 'saldo awal' : sql.exec<{ number: string | null }>('SELECT number FROM bills WHERE id = ?', target).toArray()[0]?.number ?? 'dokumen')
  for (const row of old.values()) if (row.bill_id !== null) adjustBillSettled(sql, row.bill_id, 'credited_total', -row.amount)
  sql.exec('DELETE FROM vendor_credit_allocations WHERE vendor_credit_id = ?', id)

  allocations.forEach((allocation, index) => {
    const at = `allocations.${index}.amount`
    if (allocation.billId === null) {
      const open = openingOpen(sql, stored.contact_id, { vendorCredit: id })
      if (allocation.amount > open) throw new LedgerError(open === 0 ? 'Pemasok ini tidak punya saldo awal yang masih terbuka.' : `Penerapan melebihi saldo awal yang masih terbuka (${open}).`, at)
    } else {
      const bill = sql.exec<{ contact_id: number; status: string; total: number; paid_total: number; credited_total: number }>(
        'SELECT contact_id, status, total, paid_total, credited_total FROM bills WHERE id = ?', allocation.billId).toArray()[0]
      if (!bill || bill.contact_id !== stored.contact_id) throw new LedgerError('Tagihan tidak ditemukan untuk pemasok ini.', `allocations.${index}.billId`)
      if (bill.status === 'draft') throw new LedgerError('Tagihan draf belum bisa dikurangi. Simpan tagihannya dulu.', `allocations.${index}.billId`)
      const balance = bill.total - bill.paid_total - bill.credited_total
      if (allocation.amount > balance) throw new LedgerError(`Penerapan melebihi sisa tagihan tagihan (${balance}).`, at)
      adjustBillSettled(sql, allocation.billId, 'credited_total', allocation.amount)
    }
    const before = old.get(allocation.billId)
    sql.exec('INSERT INTO vendor_credit_allocations (vendor_credit_id, bill_id, amount, date) VALUES (?, ?, ?, ?)', id, allocation.billId, allocation.amount, before && before.amount === allocation.amount ? before.date : today)
  })
  sql.exec('UPDATE vendor_credits SET applied_total = ?, version = version + 1 WHERE id = ?', applied, id)
  return { vendorCredit: getVendorCredit(sql, id)! }
}

/** Pays back part of what is left of a credit note, from a cash or bank account, posting it. Throws LedgerError; run inside `posting(...)`. */
export function addRefund(sql: SqlStorage, userId: number, id: number, input: VendorRefundInput): { vendorCredit: VendorCredit } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = storedCredit(sql, id)
  if (!stored) throw missing()
  refuseDocumentDates(books, input.date, undefined, 'Pengembalian')
  refuseRefundBefore(stored.date, input.date)
  const balance = stored.total - stored.applied_total - stored.refunded_total
  if (input.amount > balance) throw new LedgerError(balance === 0 ? 'Nota kredit ini sudah habis dipakai.' : `Pengembalian melebihi sisa nota kredit (${balance}).`, 'amount')
  const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', input.accountId).toArray()[0]
  if (!account) throw new LedgerError('Akun tidak ditemukan.', 'accountId')
  if (!['cash', 'bank'].includes(accountType(account.type)?.key ?? '')) throw new LedgerError('Pengembalian harus lewat akun kas atau bank.', 'accountId')

  const refundId = sql.exec<{ id: number }>('INSERT INTO vendor_credit_refunds (vendor_credit_id, date, account_id, amount, reference, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    id, input.date, input.accountId, input.amount, input.reference, userId).one().id
  sql.exec('UPDATE vendor_credits SET refunded_total = refunded_total + ?, version = version + 1 WHERE id = ?', input.amount, id)
  const payable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'payable'").one().id
  try {
    postEntries(sql, { type: 'vendor_credit_refund', id: refundId, date: input.date, currency: books.base_currency, rate: '1' },
      vendorRefundEntries({ number: stored.number, contactId: stored.contact_id, amount: input.amount, accountId: input.accountId, payableId: payable }))
  } catch (error) {
    if (error instanceof LedgerError && error.field === 'entries.0.accountId') throw new LedgerError(error.message, 'accountId', error.status)
    throw error
  }
  return { vendorCredit: getVendorCredit(sql, id)! }
}

/** Removes a refund and its entries, giving its amount back to the credit note. Refused (LedgerError) when its date is locked. */
export function deleteRefund(sql: SqlStorage, id: number, refundId: number): { vendorCredit: VendorCredit } {
  const refund = sql.exec<{ amount: number; date: string }>('SELECT amount, date FROM vendor_credit_refunds WHERE id = ? AND vendor_credit_id = ?', refundId, id).toArray()[0]
  if (!refund) throw new LedgerError('Pengembalian tidak ditemukan.', undefined, 404)
  unpostEntries(sql, { type: 'vendor_credit_refund', id: refundId })
  sql.exec('DELETE FROM vendor_credit_refunds WHERE id = ?', refundId)
  sql.exec('UPDATE vendor_credits SET refunded_total = refunded_total - ?, version = version + 1 WHERE id = ?', refund.amount, id)
  return { vendorCredit: getVendorCredit(sql, id)! }
}
