// Credit notes: the rules and SQL. Runs inside the Db Durable Object. A credit note is posted at once (no drafts): it puts
// income, tax, and discount back and credits the customer's receivable. What is left of it (`balance`) can be applied to
// the customer's invoices or opening balance (this moves no money, only the balances of the invoices, so it posts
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
import type { AllocationInput, CreditNote, CreditNoteAllocation, CreditNoteInput, CreditNoteRefund, CreditNoteSummary, CreditOpenItems, RefundInput } from './contract'
import { adjustInvoiceSettled } from './invoices'
import { lineIdsOf, moveDocumentStock, stockLines } from '@/features/inventory/documents'
import { CREDIT_NOTE_LINES, resolveLines, taxAccountsOf } from './lines'
import { lineFieldOf, readLines, storedTotals, totalsOf, writeLines } from '@/features/items/document-lines'
import { openingOpen } from './payments'
import { creditNoteEntries, refundEntries } from './sales-entries'
import { salesAccount } from './server'

const missing = () => new LedgerError('Nota kredit tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT n.id, n.number, n.contact_id, c.display_name AS contact_name, n.date, n.reference, n.total, n.applied_total, n.refunded_total,
    n.total - n.applied_total - n.refunded_total AS balance, CASE WHEN n.total - n.applied_total - n.refunded_total > 0 THEN 'open' ELSE 'closed' END AS state
  FROM credit_notes n JOIN contacts c ON c.id = n.contact_id)`

const CREDIT_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', total: 'total', balance: 'balance' },
  defaultSort: '-date',
  facets: { status: { column: 'state', values: { open: 'open', closed: 'closed' } } },
}

type SummaryRow = CreditNoteSummary & { state: string }

/** Credit notes, one page: `?q=&status=open|closed&from=&to=&sort=&page=&size=`; `contactId` limits it to one customer. `open` is the ones with something left. */
export function listCreditNotes(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<CreditNoteSummary> {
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

type HeaderRow = Omit<CreditNote, 'lines' | 'totals' | 'allocations' | 'refunds' | 'prices_include_tax'> & { prices_include_tax: number; state?: string }

export function getCreditNote(sql: SqlStorage, id: number): CreditNote | null {
  const header = sql.exec<HeaderRow>(`SELECT s.id, s.number, s.contact_id, s.contact_name, s.date, s.reference, s.total, s.applied_total, s.refunded_total, s.balance,
      n.currency_code, n.exchange_rate, n.notes, n.terms, n.prices_include_tax, n.discount_kind, n.discount_value, n.subtotal, n.discount_total, n.adjustment, n.tax_total,
      n.version, n.created_at, cu.username AS created_by_name, n.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN credit_notes n ON n.id = s.id LEFT JOIN users cu ON cu.id = n.created_by LEFT JOIN users uu ON uu.id = n.updated_by WHERE s.id = ?`, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, CREDIT_NOTE_LINES, id)
  const allocations = sql.exec<CreditNoteAllocation>(`SELECT a.invoice_id, i.number AS invoice_number, a.amount, a.date FROM credit_note_allocations a LEFT JOIN invoices i ON i.id = a.invoice_id
    WHERE a.credit_note_id = ? ORDER BY a.invoice_id IS NOT NULL, i.date, a.id`, id).toArray()
  const refunds = sql.exec<CreditNoteRefund>(`SELECT r.id, r.date, r.account_id, a.code || ' ' || a.name AS account_name, r.amount, r.reference FROM credit_note_refunds r JOIN accounts a ON a.id = r.account_id
    WHERE r.credit_note_id = ? ORDER BY r.date, r.id`, id).toArray()
  return { ...header, prices_include_tax: header.prices_include_tax === 1, lines, allocations, refunds,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number; date: string; total: number; applied_total: number; refunded_total: number; version: number }
const storedNote = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, total, applied_total, refunded_total, version FROM credit_notes WHERE id = ?', id).toArray()[0]

/**
 * Creates (`id` undefined) or updates a credit note, posting its entries in the same write. Throws LedgerError; run inside
 * `posting(...)`. Refuses a stale version, a locked date, a customer that is not an active customer, a total below what
 * was applied and refunded, and a change of customer once any of it was applied or refunded.
 */
export function saveCreditNote(sql: SqlStorage, userId: number, input: CreditNoteInput, id?: number): { creditNote: CreditNote } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedNote(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Nota kredit ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Nota kredit')
  if (stored) refuseDateAfterFirst(sql, 'credit_note_refunds', 'credit_note_id', stored.id, input.date, 'Tanggal nota kredit tidak boleh setelah pengembaliannya')

  const contact = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'customer') throw new LedgerError('Pelanggan tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pelanggan itu nonaktif.', 'contactId')

  const lines = resolveLines(sql, input.lines, CREDIT_NOTE_LINES, stored?.id)
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines)
  const used = stored ? stored.applied_total + stored.refunded_total : 0
  if (stored && used > 0) {
    if (stored.contact_id !== input.contactId) throw new LedgerError('Pelanggan tidak bisa diganti: nota kredit ini sudah diterapkan atau dikembalikan.', 'contactId')
    if (totals.total < used) throw new LedgerError(`Total nota kredit tidak boleh kurang dari yang sudah diterapkan dan dikembalikan (${used}).`, 'adjustment')
  }

  const number = claimNumber(sql, 'credit_note', 'credit_notes', input.number, stored ?? null)
  const header = [number, input.contactId, input.date, books.base_currency, input.reference, input.notes, input.terms, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total] as const
  const noteId = stored
    ? (sql.exec(`UPDATE credit_notes SET number = ?, contact_id = ?, date = ?, currency_code = ?, reference = ?, notes = ?, terms = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO credit_notes (number, contact_id, date, currency_code, reference, notes, terms, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, CREDIT_NOTE_LINES, noteId, lines, totals)
  // Goods returned by the customer come back at the average cost of their date (a line with "kembalikan ke stok" off moves none).
  moveDocumentStock(sql, { type: 'credit_note', id: noteId }, input.date, 'in', stockLines(lines, totals), lineIdsOf(sql, CREDIT_NOTE_LINES.table, CREDIT_NOTE_LINES.key, noteId), 'average')

  const receivable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'receivable'").one().id
  const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
  const entries = creditNoteEntries({ number, contactId: input.contactId, totals, lines, taxAccounts,
    accounts: { debit: receivable, discount: totals.discountTotal > 0 ? salesAccount(sql, 'discount') : null, rounding } })
  try {
    postEntries(sql, { type: 'credit_note', id: noteId, date: input.date, currency: books.base_currency, rate: '1' }, entries)
  } catch (error) { throw lineFieldOf(error, entries.map((entry) => entry.line)) }
  return { creditNote: getCreditNote(sql, noteId)! }
}

/** Deletes a credit note, its lines, and its entries. Refused (LedgerError) while any of it is applied or refunded, and when its date is locked. */
export function deleteCreditNote(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedNote(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Nota kredit')
  if (stored.applied_total > 0 || stored.refunded_total > 0) throw new LedgerError('Nota kredit ini sudah diterapkan atau dikembalikan. Lepas penerapannya dan hapus pengembaliannya terlebih dahulu.', undefined, 409)
  moveDocumentStock(sql, { type: 'credit_note', id }, stored.date, 'in', [], [], 'average')
  unpostEntries(sql, { type: 'credit_note', id })
  sql.exec('DELETE FROM credit_note_lines WHERE credit_note_id = ?', id)
  sql.exec('DELETE FROM credit_notes WHERE id = ?', id)
  return { deleted: true }
}

/** What a credit note can be applied to now: the customer's open invoices and opening balance (its own allocations count as available). */
export function creditOpenItems(sql: SqlStorage, id: number): CreditOpenItems | null {
  const stored = storedNote(sql, id)
  if (!stored) return null
  const settled = '(i.paid_total + i.credited_total + i.written_off_total)'
  const invoices = sql.exec<CreditOpenItems['invoices'][number]>(`SELECT i.id, i.number, i.date, i.due_date, i.total, i.total - ${settled} + coalesce(a.amount, 0) AS available, coalesce(a.amount, 0) AS allocated
    FROM invoices i LEFT JOIN credit_note_allocations a ON a.invoice_id = i.id AND a.credit_note_id = ?
    WHERE i.contact_id = ? AND i.status != 'draft' AND (i.total - ${settled} > 0 OR a.amount IS NOT NULL) ORDER BY i.due_date, i.date, i.id`, id, stored.contact_id).toArray()
  const own = sql.exec<{ n: number }>('SELECT coalesce(sum(amount), 0) AS n FROM credit_note_allocations WHERE credit_note_id = ? AND invoice_id IS NULL', id).one().n
  return { invoices, opening: { available: openingOpen(sql, stored.contact_id, { creditNote: id }), allocated: own }, limit: stored.total - stored.refunded_total }
}

/**
 * Sets how a credit note is applied: the old allocations are taken back off the invoices, then the new ones are checked
 * and applied (an empty list takes everything back). Posts nothing. Throws LedgerError; run inside `posting(...)`. Refuses
 * a duplicate target, a draft or another customer's invoice, an amount above an invoice's balance (or the opening balance still
 * open), and a total above what is left of the credit note after its refunds.
 */
export function applyCreditNote(sql: SqlStorage, id: number, allocations: readonly AllocationInput[], version?: number): { creditNote: CreditNote } {
  const books = getBooks(sql)
  const stored = storedNote(sql, id)
  if (!books || !stored) throw missing()
  if (version !== undefined && version !== stored.version) throw new LedgerError('Nota kredit ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  const today = todayIn(books.timezone)
  const seen = new Set<number | null>()
  allocations.forEach((allocation, index) => {
    if (seen.has(allocation.invoiceId)) throw new LedgerError(allocation.invoiceId === null ? 'Saldo awal muncul dua kali.' : 'Faktur ini muncul dua kali.', `allocations.${index}.invoiceId`)
    seen.add(allocation.invoiceId)
  })
  const applied = allocations.reduce((sum, allocation) => sum + allocation.amount, 0)
  const limit = stored.total - stored.refunded_total
  if (applied > limit) throw new LedgerError(`Penerapan (${applied}) melebihi sisa nota kredit (${limit}).`, 'allocations')

  const old = new Map(sql.exec<{ invoice_id: number | null; amount: number; date: string }>('SELECT invoice_id, amount, date FROM credit_note_allocations WHERE credit_note_id = ?', id).toArray().map((row) => [row.invoice_id, row]))
  refuseLockedAllocations(books, today, old, allocations.map((allocation) => ({ key: allocation.invoiceId, amount: allocation.amount })),
    (target) => target === null ? 'saldo awal' : sql.exec<{ number: string | null }>('SELECT number FROM invoices WHERE id = ?', target).toArray()[0]?.number ?? 'dokumen')
  for (const row of old.values()) if (row.invoice_id !== null) adjustInvoiceSettled(sql, row.invoice_id, 'credited_total', -row.amount)
  sql.exec('DELETE FROM credit_note_allocations WHERE credit_note_id = ?', id)

  allocations.forEach((allocation, index) => {
    const at = `allocations.${index}.amount`
    if (allocation.invoiceId === null) {
      const open = openingOpen(sql, stored.contact_id, { creditNote: id })
      if (allocation.amount > open) throw new LedgerError(open === 0 ? 'Pelanggan ini tidak punya saldo awal yang masih terbuka.' : `Penerapan melebihi saldo awal yang masih terbuka (${open}).`, at)
    } else {
      const invoice = sql.exec<{ contact_id: number; status: string; total: number; paid_total: number; credited_total: number; written_off_total: number }>(
        'SELECT contact_id, status, total, paid_total, credited_total, written_off_total FROM invoices WHERE id = ?', allocation.invoiceId).toArray()[0]
      if (!invoice || invoice.contact_id !== stored.contact_id) throw new LedgerError('Faktur tidak ditemukan untuk pelanggan ini.', `allocations.${index}.invoiceId`)
      if (invoice.status === 'draft') throw new LedgerError('Faktur draf belum bisa dikurangi. Simpan fakturnya dulu.', `allocations.${index}.invoiceId`)
      const balance = invoice.total - invoice.paid_total - invoice.credited_total - invoice.written_off_total
      if (allocation.amount > balance) throw new LedgerError(`Penerapan melebihi sisa tagihan faktur (${balance}).`, at)
      adjustInvoiceSettled(sql, allocation.invoiceId, 'credited_total', allocation.amount)
    }
    const before = old.get(allocation.invoiceId)
    sql.exec('INSERT INTO credit_note_allocations (credit_note_id, invoice_id, amount, date) VALUES (?, ?, ?, ?)', id, allocation.invoiceId, allocation.amount, before && before.amount === allocation.amount ? before.date : today)
  })
  sql.exec('UPDATE credit_notes SET applied_total = ?, version = version + 1 WHERE id = ?', applied, id)
  return { creditNote: getCreditNote(sql, id)! }
}

/** Pays back part of what is left of a credit note, from a cash or bank account, posting it. Throws LedgerError; run inside `posting(...)`. */
export function addRefund(sql: SqlStorage, userId: number, id: number, input: RefundInput): { creditNote: CreditNote } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = storedNote(sql, id)
  if (!stored) throw missing()
  refuseDocumentDates(books, input.date, undefined, 'Pengembalian')
  refuseRefundBefore(stored.date, input.date)
  const balance = stored.total - stored.applied_total - stored.refunded_total
  if (input.amount > balance) throw new LedgerError(balance === 0 ? 'Nota kredit ini sudah habis dipakai.' : `Pengembalian melebihi sisa nota kredit (${balance}).`, 'amount')
  const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', input.accountId).toArray()[0]
  if (!account) throw new LedgerError('Akun tidak ditemukan.', 'accountId')
  if (!['cash', 'bank'].includes(accountType(account.type)?.key ?? '')) throw new LedgerError('Pengembalian harus lewat akun kas atau bank.', 'accountId')

  const refundId = sql.exec<{ id: number }>('INSERT INTO credit_note_refunds (credit_note_id, date, account_id, amount, reference, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    id, input.date, input.accountId, input.amount, input.reference, userId).one().id
  sql.exec('UPDATE credit_notes SET refunded_total = refunded_total + ?, version = version + 1 WHERE id = ?', input.amount, id)
  const receivable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'receivable'").one().id
  try {
    postEntries(sql, { type: 'credit_note_refund', id: refundId, date: input.date, currency: books.base_currency, rate: '1' },
      refundEntries({ number: stored.number, contactId: stored.contact_id, amount: input.amount, accountId: input.accountId, receivableId: receivable }))
  } catch (error) {
    if (error instanceof LedgerError && error.field === 'entries.1.accountId') throw new LedgerError(error.message, 'accountId', error.status)
    throw error
  }
  return { creditNote: getCreditNote(sql, id)! }
}

/** Removes a refund and its entries, giving its amount back to the credit note. Refused (LedgerError) when its date is locked. */
export function deleteRefund(sql: SqlStorage, id: number, refundId: number): { creditNote: CreditNote } {
  const refund = sql.exec<{ amount: number; date: string }>('SELECT amount, date FROM credit_note_refunds WHERE id = ? AND credit_note_id = ?', refundId, id).toArray()[0]
  if (!refund) throw new LedgerError('Pengembalian tidak ditemukan.', undefined, 404)
  unpostEntries(sql, { type: 'credit_note_refund', id: refundId })
  sql.exec('DELETE FROM credit_note_refunds WHERE id = ?', refundId)
  sql.exec('UPDATE credit_notes SET refunded_total = refunded_total - ?, version = version + 1 WHERE id = ?', refund.amount, id)
  return { creditNote: getCreditNote(sql, id)! }
}
