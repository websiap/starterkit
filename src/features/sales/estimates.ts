// Estimates (quotes): the rules and SQL. Runs inside the Db Durable Object. An estimate posts nothing, so the lock
// date and the books' start do not apply to it. It becomes an invoice through the invoice form (`estimateId` on a new
// invoice, see invoices.ts), which marks it converted; until that invoice is deleted the estimate stays as it was.
import { addDays } from '@/features/ledger/documents'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { NOT_SET_UP, isDate } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { todayIn } from '@/ui/period'
import { ESTIMATE_VALID_DAYS, SETTABLE_ESTIMATE_STATUSES, type Estimate, type EstimateInput, type EstimateStatus, type EstimateSummary } from './contract'
import { ESTIMATE_LINES, resolveLines } from './lines'
import { readLines, storedTotals, totalsOf, writeLines } from '@/features/items/document-lines'

const missing = () => new LedgerError('Penawaran tidak ditemukan.', undefined, 404)

const summaryQuery = (today: string) => `(SELECT e.id, e.number, e.contact_id, c.display_name AS contact_name, e.date, e.expiry_date, e.reference, e.total, e.status,
    CASE WHEN e.status IN ('draft', 'sent') AND e.expiry_date < '${today}' THEN 1 ELSE 0 END AS expired, e.converted_invoice_id
  FROM estimates e JOIN contacts c ON c.id = e.contact_id)`

const ESTIMATE_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', expiry: 'expiry_date', total: 'total' },
  defaultSort: '-date',
  facets: { status: { column: 'status', values: { draft: 'draft', sent: 'sent', accepted: 'accepted', rejected: 'rejected', converted: 'converted' } } },
}

type SummaryRow = Omit<EstimateSummary, 'expired'> & { expired: number }

/** Estimates, one page: `?q=&status=&from=&to=&sort=&page=&size=`; `contactId` limits it to one customer. */
export function listEstimates(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<EstimateSummary> {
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
  const page = listPage<SummaryRow>(sql, summaryQuery(todayIn(books.timezone)), '*', ESTIMATE_LIST, parseListQuery(params, ESTIMATE_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
  return { total: page.total, items: page.items.map((row) => ({ ...row, expired: row.expired === 1 })) }
}

type HeaderRow = Omit<Estimate, 'lines' | 'totals' | 'expired' | 'prices_include_tax' | 'shared'> & { expired: number; prices_include_tax: number; shared: number }

export function getEstimate(sql: SqlStorage, id: number): Estimate | null {
  const books = getBooks(sql)
  const today = books ? todayIn(books.timezone) : '0000-00-00'
  const header = sql.exec<HeaderRow>(`SELECT e.id, e.number, e.contact_id, c.display_name AS contact_name, e.date, e.expiry_date, e.reference, e.total, e.status,
      CASE WHEN e.status IN ('draft', 'sent') AND e.expiry_date < ? THEN 1 ELSE 0 END AS expired, e.converted_invoice_id, i.number AS converted_invoice_number, e.sent_at, e.viewed_at, e.share_token IS NOT NULL AS shared,
      e.currency_code, e.exchange_rate, e.notes, e.terms, e.prices_include_tax, e.discount_kind, e.discount_value, e.subtotal, e.discount_total, e.adjustment, e.tax_total,
      e.version, e.created_at, cu.username AS created_by_name, e.updated_at, uu.username AS updated_by_name
    FROM estimates e JOIN contacts c ON c.id = e.contact_id LEFT JOIN invoices i ON i.id = e.converted_invoice_id
      LEFT JOIN users cu ON cu.id = e.created_by LEFT JOIN users uu ON uu.id = e.updated_by WHERE e.id = ?`, today, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, ESTIMATE_LINES, id)
  return { ...header, expired: header.expired === 1, shared: header.shared === 1, prices_include_tax: header.prices_include_tax === 1, lines,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: header.discount_kind, discount_value: header.discount_value, adjustment: header.adjustment }) }
}

type Stored = { id: number; number: string; contact_id: number; status: EstimateStatus; version: number; converted_invoice_id: number | null }
const storedEstimate = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, status, version, converted_invoice_id FROM estimates WHERE id = ?', id).toArray()[0]

function refuseConverted(sql: SqlStorage, stored: Stored): void {
  if (stored.status !== 'converted') return
  const invoice = stored.converted_invoice_id === null ? null : sql.exec<{ number: string }>('SELECT number FROM invoices WHERE id = ?', stored.converted_invoice_id).toArray()[0]
  throw new LedgerError(`Penawaran ini sudah dijadikan faktur${invoice ? ` ${invoice.number}` : ''}. Hapus fakturnya dulu bila penawaran perlu diubah.`, undefined, 409)
}

/**
 * Creates (`id` undefined) or updates an estimate. A new one is a draft; saving never changes the status. Throws
 * LedgerError; run inside `posting(...)`. Refuses a stale version, a customer that is not an active customer, and
 * changing an estimate that has become an invoice.
 */
export function saveEstimate(sql: SqlStorage, userId: number, input: EstimateInput, id?: number): { estimate: Estimate } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedEstimate(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored) refuseConverted(sql, stored)
  if (stored && input.version !== stored.version) throw new LedgerError('Penawaran ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)

  const contact = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'customer') throw new LedgerError('Pelanggan tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pelanggan itu nonaktif.', 'contactId')
  const expiryDate = input.expiryDate ?? addDays(input.date, ESTIMATE_VALID_DAYS)
  if (expiryDate < input.date) throw new LedgerError('Tanggal kedaluwarsa tidak boleh sebelum tanggal penawaran.', 'expiryDate')

  const lines = resolveLines(sql, input.lines, ESTIMATE_LINES, stored?.id)
  const totals = totalsOf(lines, input)
  const number = claimNumber(sql, 'estimate', 'estimates', input.number, stored ?? null)
  const header = [number, input.contactId, input.date, expiryDate, books.base_currency, input.reference, input.notes, input.terms, input.pricesIncludeTax ? 1 : 0,
    input.discountKind, input.discountValue, totals.subtotal, totals.discountTotal, totals.adjustment, totals.taxTotal, totals.total] as const
  const estimateId = stored
    ? (sql.exec(`UPDATE estimates SET number = ?, contact_id = ?, date = ?, expiry_date = ?, currency_code = ?, reference = ?, notes = ?, terms = ?, prices_include_tax = ?, discount_kind = ?,
        discount_value = ?, subtotal = ?, discount_total = ?, adjustment = ?, tax_total = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1
        WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO estimates (number, contact_id, date, expiry_date, currency_code, reference, notes, terms, prices_include_tax, discount_kind, discount_value, subtotal,
        discount_total, adjustment, tax_total, total, status, exchange_rate, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, ESTIMATE_LINES, estimateId, lines, totals)
  return { estimate: getEstimate(sql, estimateId)! }
}

/** Marks an estimate draft, sent, accepted, or rejected (never converted; that comes from making an invoice). */
export function setEstimateStatus(sql: SqlStorage, id: number, status: string): { estimate: Estimate } {
  const stored = storedEstimate(sql, id)
  if (!stored) throw missing()
  if (!(SETTABLE_ESTIMATE_STATUSES as readonly string[]).includes(status)) throw new LedgerError('Status tidak valid.', 'status')
  refuseConverted(sql, stored)
  sql.exec(`UPDATE estimates SET status = ?, sent_at = CASE WHEN ? = 'sent' AND sent_at IS NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE sent_at END, version = version + 1 WHERE id = ?`, status, status, id)
  return { estimate: getEstimate(sql, id)! }
}

/** Deletes an estimate and its lines. Refused (LedgerError) once it has become an invoice. */
export function deleteEstimate(sql: SqlStorage, id: number): { deleted: true } {
  const stored = storedEstimate(sql, id)
  if (!stored) throw missing()
  refuseConverted(sql, stored)
  sql.exec('DELETE FROM estimate_lines WHERE estimate_id = ?', id)
  sql.exec('DELETE FROM estimates WHERE id = ?', id)
  return { deleted: true }
}

/**
 * Called when an invoice is created from an estimate, inside the same write: checks that the estimate can still be
 * converted and for this customer, and returns a function that marks it converted once the invoice exists.
 */
export function claimEstimate(sql: SqlStorage, estimateId: number, contactId: number): (invoiceId: number) => void {
  const estimate = storedEstimate(sql, estimateId)
  if (!estimate) throw new LedgerError('Penawaran tidak ditemukan.', 'estimateId')
  if (estimate.status === 'converted') {
    const invoice = estimate.converted_invoice_id === null ? null : sql.exec<{ number: string }>('SELECT number FROM invoices WHERE id = ?', estimate.converted_invoice_id).toArray()[0]
    throw new LedgerError(`Penawaran ${estimate.number} sudah dijadikan faktur${invoice ? ` ${invoice.number}` : ''}.`, 'estimateId', 409)
  }
  if (estimate.contact_id !== contactId) throw new LedgerError('Penawaran itu untuk pelanggan lain.', 'contactId')
  return (invoiceId) => { sql.exec("UPDATE estimates SET status = 'converted', converted_invoice_id = ?, version = version + 1 WHERE id = ?", invoiceId, estimateId) }
}

/** Called when an invoice is deleted: an estimate made into it is open again (accepted, since it was good enough to invoice). */
export function releaseEstimate(sql: SqlStorage, invoiceId: number): void {
  sql.exec("UPDATE estimates SET status = 'accepted', converted_invoice_id = NULL, version = version + 1 WHERE converted_invoice_id = ?", invoiceId)
}
