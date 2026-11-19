// Write-offs of bad debts: the rules and SQL. Runs inside the Db Durable Object. A write-off clears part of what a
// customer owes on a posted invoice into an expense account (Dr the account, Cr the customer's receivable). It can be
// partial and repeated, and each one can be removed on its own, which gives its amount back to the invoice.
import { NOT_SET_UP } from '@/features/ledger/contract'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import type { Invoice, WriteOffInput } from './contract'
import { adjustInvoiceSettled, getInvoice } from './invoices'
import { assertSalesAccount, salesAccount } from './server'
import { writeOffEntries } from './sales-entries'

/**
 * Writes `input.amount` off an invoice's balance. Throws LedgerError; run inside `posting(...)`. Refuses a draft
 * invoice, a date before the invoice or in a locked period, an amount above the balance, and an account that is not
 * an active expense account (none given: the one chosen on the sales settings page).
 */
export function addWriteOff(sql: SqlStorage, userId: number, invoiceId: number, input: WriteOffInput): { invoice: Invoice } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const invoice = sql.exec<{ number: string; contact_id: number; date: string; status: string; total: number; paid_total: number; credited_total: number; written_off_total: number }>(
    'SELECT number, contact_id, date, status, total, paid_total, credited_total, written_off_total FROM invoices WHERE id = ?', invoiceId).toArray()[0]
  if (!invoice) throw new LedgerError('Faktur tidak ditemukan.', undefined, 404)
  if (invoice.status === 'draft') throw new LedgerError('Faktur draf belum punya piutang. Simpan fakturnya dulu.', undefined, 409)
  refuseDocumentDates(books, input.date, undefined, 'Penghapusan')
  if (input.date < invoice.date) throw new LedgerError('Tanggal penghapusan tidak boleh sebelum tanggal faktur.', 'date')
  const balance = invoice.total - invoice.paid_total - invoice.credited_total - invoice.written_off_total
  if (input.amount > balance) throw new LedgerError(balance === 0 ? 'Faktur ini sudah tidak punya sisa tagihan.' : `Jumlah melebihi sisa tagihan faktur (${balance}).`, 'amount')
  if (input.accountId !== null) assertSalesAccount(sql, input.accountId, 'writeOff', 'accountId')
  const accountId = input.accountId ?? salesAccount(sql, 'writeOff')

  const id = sql.exec<{ id: number }>('INSERT INTO invoice_write_offs (invoice_id, date, account_id, amount, memo, created_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    invoiceId, input.date, accountId, input.amount, input.memo, userId).one().id
  adjustInvoiceSettled(sql, invoiceId, 'written_off_total', input.amount)
  const receivable = sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'receivable'").one().id
  try {
    postEntries(sql, { type: 'invoice_write_off', id, date: input.date, currency: books.base_currency, rate: '1' },
      writeOffEntries({ number: invoice.number, contactId: invoice.contact_id, amount: input.amount, accountId, receivableId: receivable, memo: input.memo }))
  } catch (error) {
    if (error instanceof LedgerError && error.field === 'entries.0.accountId') throw new LedgerError(error.message, 'accountId', error.status)
    throw error
  }
  return { invoice: getInvoice(sql, invoiceId)! }
}

/** Removes a write-off and its entries, giving its amount back to the invoice. Refused (LedgerError) when its date is locked. */
export function deleteWriteOff(sql: SqlStorage, invoiceId: number, writeOffId: number): { invoice: Invoice } {
  const row = sql.exec<{ amount: number }>('SELECT amount FROM invoice_write_offs WHERE id = ? AND invoice_id = ?', writeOffId, invoiceId).toArray()[0]
  if (!row) throw new LedgerError('Penghapusan tidak ditemukan.', undefined, 404)
  unpostEntries(sql, { type: 'invoice_write_off', id: writeOffId })
  sql.exec('DELETE FROM invoice_write_offs WHERE id = ?', writeOffId)
  adjustInvoiceSettled(sql, invoiceId, 'written_off_total', -row.amount)
  return { invoice: getInvoice(sql, invoiceId)! }
}
