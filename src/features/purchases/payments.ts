// Payments made: the rules and SQL. Runs inside the Db Durable Object. A payment is posted at once (no drafts):
// the payable of the vendor is debited and the payment account credited with the whole amount, and its allocations
// lower the balances of the bills they name (or of the vendor's opening balance). All in one write, run inside
// `posting(...)`, so a refusal undoes the payment, its allocations, the bills' new balances, and its number.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP } from '@/features/ledger/contract'
import { refuseBankFee, refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { isDate } from '@/features/ledger/contract'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { OpenBills, PaymentMade, PaymentMadeAllocation, PaymentMadeInput, PaymentMadeSummary } from './contract'
import { adjustBillSettled } from './bills'
import { paymentEntries } from './payment-entries'

const missing = () => new LedgerError('Pembayaran tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT p.id, p.number, p.contact_id, c.display_name AS contact_name, p.date, p.payment_account_id, a.code || ' ' || a.name AS payment_account_name,
    p.reference, p.amount, p.unapplied, CASE WHEN p.unapplied > 0 THEN 1 ELSE 0 END AS has_credit
  FROM payments_made p JOIN contacts c ON c.id = p.contact_id JOIN accounts a ON a.id = p.payment_account_id)`

const PAYMENT_LIST: ListSpec = {
  search: "number || ' ' || contact_name || ' ' || reference",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', amount: 'amount', unapplied: 'unapplied' },
  defaultSort: '-date',
  facets: { credit: { column: 'has_credit', values: { open: 1 } } },
}

type SummaryRow = PaymentMadeSummary & { has_credit: number }

/** Payments, one page: `?q=&credit=open&from=&to=&sort=&page=&size=`; `contactId` limits it to one vendor. `credit=open` is the ones with credit left. */
export function listPayments(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<PaymentMadeSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (contactId !== null) { where.push('contact_id = ?'); values.push(contactId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  const page = listPage<SummaryRow>(sql, SUMMARY, '*', PAYMENT_LIST, parseListQuery(params, PAYMENT_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
  return { total: page.total, items: page.items.map(({ has_credit, ...row }) => row) }
}

export function getPayment(sql: SqlStorage, id: number): PaymentMade | null {
  const header = sql.exec<Omit<PaymentMade, 'allocations'>>(`SELECT s.id, s.number, s.contact_id, s.contact_name, s.date, s.payment_account_id, s.payment_account_name, s.reference, s.amount, s.unapplied,
      p.fee, p.fee_account_id, CASE WHEN fa.id IS NULL THEN NULL ELSE fa.code || ' ' || fa.name END AS fee_account_name,
      p.currency_code, p.exchange_rate, p.notes, p.version, p.created_at, cu.username AS created_by_name, p.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN payments_made p ON p.id = s.id LEFT JOIN accounts fa ON fa.id = p.fee_account_id LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users uu ON uu.id = p.updated_by WHERE s.id = ?`, id).toArray()[0]
  if (!header) return null
  const allocations = sql.exec<PaymentMadeAllocation>(`SELECT a.bill_id, i.number AS bill_number, a.amount FROM payment_made_allocations a LEFT JOIN bills i ON i.id = a.bill_id
    WHERE a.payment_id = ? ORDER BY a.bill_id IS NOT NULL, i.date, a.id`, id).toArray()
  const { has_credit: _unused, ...rest } = header as typeof header & { has_credit?: number }
  return { ...rest, allocations }
}

/**
 * What a vendor's opening balance still has open: the opening balance (what we owed, from its entries on the payable
 * account) less what payments made have been allocated to it, leaving out the allocation of the payment being edited
 * and vendor credits have been allocated to it, leaving out the allocation of the payment or vendor credit being edited
 * (`except`), so an edit can keep it.
 */
export function openingOpen(sql: SqlStorage, contactId: number, except: { payment?: number; vendorCredit?: number } = {}): number {
  const opening = sql.exec<{ n: number }>(`SELECT coalesce(sum(e.credit - e.debit), 0) AS n FROM ledger_entries e JOIN accounts a ON a.id = e.account_id
    WHERE e.contact_id = ? AND e.source_type = 'opening' AND a.type = 'accounts-payable'`, contactId).one().n
  const paid = sql.exec<{ n: number }>(`SELECT coalesce(sum(a.amount), 0) AS n FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id
    WHERE a.bill_id IS NULL AND p.contact_id = ? AND p.id != ?`, contactId, except.payment ?? 0).one().n
  const credited = sql.exec<{ n: number }>(`SELECT coalesce(sum(a.amount), 0) AS n FROM vendor_credit_allocations a JOIN vendor_credits c ON c.id = a.vendor_credit_id
    WHERE a.bill_id IS NULL AND c.contact_id = ? AND c.id != ?`, contactId, except.vendorCredit ?? 0).one().n
  return Math.max(0, opening - paid - credited)
}

/** What a payment of this vendor can be allocated to (`paymentId`: the payment being edited, whose own allocations count as available). */
export function openItems(sql: SqlStorage, contactId: number, paymentId = 0): OpenBills {
  const settled = '(i.paid_total + i.credited_total)'
  const bills = sql.exec<OpenBills['bills'][number]>(`SELECT i.id, i.number, i.date, i.due_date, i.total, i.total - ${settled} + coalesce(a.amount, 0) AS available, coalesce(a.amount, 0) AS allocated
    FROM bills i LEFT JOIN payment_made_allocations a ON a.bill_id = i.id AND a.payment_id = ?
    WHERE i.contact_id = ? AND i.status != 'draft' AND (i.total - ${settled} > 0 OR a.amount IS NOT NULL) ORDER BY i.due_date, i.date, i.id`, paymentId, contactId).toArray()
  const own = sql.exec<{ n: number }>('SELECT coalesce(sum(amount), 0) AS n FROM payment_made_allocations WHERE payment_id = ? AND bill_id IS NULL', paymentId).one().n
  const credit = sql.exec<{ n: number }>('SELECT coalesce(sum(unapplied), 0) AS n FROM payments_made WHERE contact_id = ? AND id != ?', contactId, paymentId).one().n
  return { bills, opening: { available: openingOpen(sql, contactId, { payment: paymentId }), allocated: own }, credit }
}

/** Takes a payment's allocations back off the bills (not the opening balance, which is computed). */
function revertAllocations(sql: SqlStorage, paymentId: number): void {
  for (const row of sql.exec<{ bill_id: number; amount: number }>('SELECT bill_id, amount FROM payment_made_allocations WHERE payment_id = ? AND bill_id IS NOT NULL', paymentId).toArray()) {
    adjustBillSettled(sql, row.bill_id, 'paid_total', -row.amount)
  }
  sql.exec('DELETE FROM payment_made_allocations WHERE payment_id = ?', paymentId)
}

type Stored = { id: number; number: string; contact_id: number; date: string; version: number }

/** A refusal from posting names an entry; the second is the payment account's (`paymentAccountId`), the third the fee account's. */
function fieldOf(error: unknown) {
  if (!(error instanceof LedgerError) || !error.field) return error
  const match = /^entries\.(\d+)\.accountId$/.exec(error.field)
  const field = match?.[1] === '1' ? 'paymentAccountId' : match?.[1] === '2' ? 'feeAccountId' : null
  return field ? new LedgerError(error.message, field, error.status) : error
}

/**
 * Creates (`id` undefined) or updates a payment. An update first takes the old allocations back, then checks and
 * applies the new ones, so editing can move money between bills. Throws LedgerError; run inside `posting(...)`.
 * Refuses a stale version, a locked date, a vendor that is not an active vendor, a payment account that is not
 * an active cash or bank account, and allocations that are duplicated, for a draft or another vendor's bill,
 * above a bill's balance (or the opening balance still open), or together above the payment's amount.
 */
export function savePayment(sql: SqlStorage, userId: number, input: PaymentMadeInput, id?: number): { payment: PaymentMade } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : sql.exec<Stored>('SELECT id, number, contact_id, date, version FROM payments_made WHERE id = ?', id).toArray()[0]
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Pembayaran ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Pembayaran')

  const contact = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
  if (!contact || contact.kind !== 'vendor') throw new LedgerError('Pemasok tidak ditemukan.', 'contactId')
  if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Pemasok itu nonaktif.', 'contactId')
  const account = sql.exec<{ type: string; active: number; children: number }>('SELECT type, active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE id = ?', input.paymentAccountId).toArray()[0]
  if (!account) throw new LedgerError('Akun tidak ditemukan.', 'paymentAccountId')
  if (!['cash', 'bank'].includes(accountType(account.type)?.key ?? '')) throw new LedgerError('Rekening pembayaran harus akun kas atau bank.', 'paymentAccountId')

  const seen = new Set<number | null>()
  input.allocations.forEach((allocation, index) => {
    if (seen.has(allocation.billId)) throw new LedgerError(allocation.billId === null ? 'Saldo awal muncul dua kali.' : 'Tagihan ini muncul dua kali.', `allocations.${index}.billId`)
    seen.add(allocation.billId)
  })
  const allocated = input.allocations.reduce((sum, allocation) => sum + allocation.amount, 0)
  if (allocated > input.amount) throw new LedgerError(`Alokasi (${allocated}) melebihi jumlah pembayaran (${input.amount}).`, 'amount')
  refuseBankFee(sql, input.fee, input.feeAccountId, input.amount)

  if (stored) revertAllocations(sql, stored.id)
  input.allocations.forEach((allocation, index) => {
    const at = `allocations.${index}.amount`
    if (allocation.billId === null) {
      const open = openingOpen(sql, input.contactId, { payment: stored?.id ?? 0 })
      if (allocation.amount > open) throw new LedgerError(open === 0 ? 'Pemasok ini tidak punya saldo awal yang masih terbuka.' : `Alokasi melebihi saldo awal yang masih terbuka (${open}).`, at)
      return
    }
    const bill = sql.exec<{ contact_id: number; status: string; total: number; paid_total: number; credited_total: number }>(
      'SELECT contact_id, status, total, paid_total, credited_total FROM bills WHERE id = ?', allocation.billId).toArray()[0]
    if (!bill || bill.contact_id !== input.contactId) throw new LedgerError('Tagihan tidak ditemukan untuk pemasok ini.', `allocations.${index}.billId`)
    if (bill.status === 'draft') throw new LedgerError('Tagihan draf belum bisa dibayar. Simpan tagihannya dulu.', `allocations.${index}.billId`)
    const balance = bill.total - bill.paid_total - bill.credited_total
    if (allocation.amount > balance) throw new LedgerError(`Alokasi melebihi sisa tagihan (${balance}).`, at)
  })

  const number = claimNumber(sql, 'payment_made', 'payments_made', input.number, stored ?? null)
  const unapplied = input.amount - allocated
  const paymentId = stored
    ? (sql.exec(`UPDATE payments_made SET number = ?, contact_id = ?, date = ?, currency_code = ?, payment_account_id = ?, amount = ?, unapplied = ?, fee = ?, fee_account_id = ?, reference = ?, notes = ?, updated_by = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`,
      number, input.contactId, input.date, books.base_currency, input.paymentAccountId, input.amount, unapplied, input.fee, input.feeAccountId, input.reference, input.notes, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO payments_made (number, contact_id, date, currency_code, payment_account_id, amount, unapplied, fee, fee_account_id, reference, notes, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, number, input.contactId, input.date, books.base_currency, input.paymentAccountId, input.amount, unapplied, input.fee, input.feeAccountId, input.reference, input.notes, userId, userId).one().id
  for (const allocation of input.allocations) {
    sql.exec('INSERT INTO payment_made_allocations (payment_id, bill_id, amount) VALUES (?, ?, ?)', paymentId, allocation.billId, allocation.amount)
    if (allocation.billId !== null) adjustBillSettled(sql, allocation.billId, 'paid_total', allocation.amount)
  }

  const payable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'payable'").one().id
  try {
    postEntries(sql, { type: 'payment_made', id: paymentId, date: input.date, currency: books.base_currency, rate: '1' },
      paymentEntries({ number, contactId: input.contactId, amount: input.amount, fee: input.fee, feeAccountId: input.feeAccountId, paymentAccountId: input.paymentAccountId, payableAccountId: payable }))
  } catch (error) { throw fieldOf(error) }
  return { payment: getPayment(sql, paymentId)! }
}

/** Deletes a payment and its entries, and gives its allocations back to the bills. Refused (LedgerError) when its date is locked. */
export function deletePayment(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = sql.exec<Stored>('SELECT id, number, contact_id, date, version FROM payments_made WHERE id = ?', id).toArray()[0]
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Pembayaran')
  unpostEntries(sql, { type: 'payment_made', id })
  revertAllocations(sql, id)
  sql.exec('DELETE FROM payments_made WHERE id = ?', id)
  return { deleted: true }
}
