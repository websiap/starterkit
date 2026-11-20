// Sales receipts: a sale paid at once. The rules and SQL, inside the Db Durable Object. It posts like an invoice but
// debits the cash or bank account instead of the receivable, with no customer on the entries, so the customer's
// balance does not move; the customer on the header is optional (a walk-in buyer) and only says who bought.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP, isDate } from '@/features/ledger/contract'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Receipt, ReceiptInput, ReceiptSummary } from './contract'
import { RECEIPT_LINES, resolveLines, taxAccountsOf } from './lines'
import { lineFieldOf, readLines, storedTotals, totalsOf, writeLines } from '@/features/items/document-lines'
import { salesAccount } from './server'
import { documentEntries } from '@/features/ledger/document-entries'
import { lineIdsOf, moveDocumentStock, stockLines } from '@/features/inventory/documents'

const missing = () => new LedgerError('Kuitansi tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT r.id, r.number, r.contact_id, c.display_name AS contact_name, r.date, r.deposit_account_id, a.code || ' ' || a.name AS deposit_account_name, r.reference, r.total
  FROM sales_receipts r LEFT JOIN contacts c ON c.id = r.contact_id JOIN accounts a ON a.id = r.deposit_account_id)`

const RECEIPT_LIST: ListSpec = {
  search: "number || ' ' || coalesce(contact_name, '') || ' ' || reference",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', total: 'total' },
  defaultSort: '-date',
  facets: {},
}

/** Receipts, one page: `?q=&from=&to=&sort=&page=&size=`; `contactId` limits it to one customer's. */
export function listReceipts(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<ReceiptSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (contactId !== null) { where.push('contact_id = ?'); values.push(contactId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  return listPage<ReceiptSummary>(sql, SUMMARY, '*', RECEIPT_LIST, parseListQuery(params, RECEIPT_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
}

type HeaderRow = Omit<Receipt, 'lines' | 'totals' | 'prices_include_tax'> & { prices_include_tax: number }

export function getReceipt(sql: SqlStorage, id: number): Receipt | null {
  const header = sql.exec<HeaderRow>(`SELECT s.id, s.number, s.contact_id, s.contact_name, s.date, s.deposit_account_id, s.deposit_account_name, s.reference, s.total,
      r.currency_code, r.exchange_rate, r.notes, r.terms, r.prices_include_tax, r.discount_kind, r.discount_value, r.subtotal, r.discount_total, r.adjustment, r.tax_total,
      r.version, r.created_at, cu.username AS created_by_name, r.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN sales_receipts r ON r.id = s.id LEFT JOIN users cu ON cu.id = r.created_by LEFT JOIN users uu ON uu.id = r.updated_by WHERE s.id = ?`, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, RECEIPT_LINES, id)
  return { ...header, prices_include_tax: header.prices_include_tax === 1, lines,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number | null; date: string; version: number }
const storedReceipt = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, version FROM sales_receipts WHERE id = ?', id).toArray()[0]

/**
 * Creates (`id` undefined) or updates a receipt, posting its entries in the same write. Throws LedgerError; run inside
 * `posting(...)`. Refuses a stale version, a locked date, a customer that is not an active customer (none is fine),
 * and a deposit account that is not an active cash or bank account.
 */
export function saveReceipt(sql: SqlStorage, userId: number, input: ReceiptInput, id?: number): { receipt: Receipt } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedReceipt(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Kuitansi ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Kuitansi')

  if (input.contactId !== null) {
    const contact = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
    if (!contact || contact.kind !== 'customer') throw new LedgerError('Pelanggan tidak ditemukan.', 'contactId')
    if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pelanggan itu nonaktif.', 'contactId')
  }
  const deposit = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', input.depositAccountId).toArray()[0]
  if (!deposit) throw new LedgerError('Akun tidak ditemukan.', 'depositAccountId')
  if (!['cash', 'bank'].includes(accountType(deposit.type)?.key ?? '')) throw new LedgerError('Rekening penerima harus akun kas atau bank.', 'depositAccountId')

  const lines = resolveLines(sql, input.lines, RECEIPT_LINES, stored?.id)
  const totals = totalsOf(lines, input)
  const taxAccounts = taxAccountsOf(sql, lines)
  const number = claimNumber(sql, 'sales_receipt', 'sales_receipts', input.number, stored ?? null)
  const header = [number, input.contactId, input.date, books.base_currency, input.depositAccountId, input.reference, input.notes, input.terms, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total] as const
  const receiptId = stored
    ? (sql.exec(`UPDATE sales_receipts SET number = ?, contact_id = ?, date = ?, currency_code = ?, deposit_account_id = ?, reference = ?, notes = ?, terms = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO sales_receipts (number, contact_id, date, currency_code, deposit_account_id, reference, notes, terms, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, RECEIPT_LINES, receiptId, lines, totals)
  moveDocumentStock(sql, { type: 'sales_receipt', id: receiptId }, input.date, 'out', stockLines(lines, totals), lineIdsOf(sql, RECEIPT_LINES.table, RECEIPT_LINES.key, receiptId), 'average')

  const rounding = totals.adjustment === 0 ? null : sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'rounding'").one().id
  const entries = documentEntries({ label: 'Kuitansi', number, contactId: null, totals, lines, taxAccounts,
    accounts: { debit: input.depositAccountId, discount: totals.discountTotal > 0 ? salesAccount(sql, 'discount') : null, rounding } })
  try {
    postEntries(sql, { type: 'sales_receipt', id: receiptId, date: input.date, currency: books.base_currency, rate: '1' }, entries)
  } catch (error) {
    const named = lineFieldOf(error, entries.map((entry) => entry.line))
    if (named instanceof LedgerError && named.field === 'entries.0.accountId') throw new LedgerError(named.message, 'depositAccountId', named.status)
    throw named
  }
  return { receipt: getReceipt(sql, receiptId)! }
}

/** Deletes a receipt, its lines, and its entries. Refused (LedgerError) when its date is locked. */
export function deleteReceipt(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedReceipt(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Kuitansi')
  moveDocumentStock(sql, { type: 'sales_receipt', id }, stored.date, 'out', [], [], 'average')
  unpostEntries(sql, { type: 'sales_receipt', id })
  sql.exec('DELETE FROM sales_receipt_lines WHERE receipt_id = ?', id)
  sql.exec('DELETE FROM sales_receipts WHERE id = ?', id)
  return { deleted: true }
}
