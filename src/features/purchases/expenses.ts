// Expenses: the rules and SQL. Runs inside the Db Durable Object. An expense is paid at once from a cash or bank account
// (no drafts, nothing owed): each line's cost and the tax are debited and the payment account credited, all in one
// write run inside `posting(...)`, so a refusal undoes the expense, its lines, and its number.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP, isDate } from '@/features/ledger/contract'
import type { DocLineInput } from '@/features/ledger/documents'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import { lineFieldOf, readLines, resolveLines, storedTotals, taxAccountsOf, totalsOf, writeLines, type LineTable } from '@/features/items/document-lines'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Expense, ExpenseInput, ExpenseSummary } from './contract'
import { expenseEntries } from './purchase-entries'

export const EXPENSE_LINES: LineTable = { table: 'expense_lines', key: 'expense_id' }

const missing = () => new LedgerError('Pengeluaran tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT e.id, e.number, e.contact_id, c.display_name AS contact_name, e.date, e.payment_account_id, a.code || ' ' || a.name AS payment_account_name, e.reference, e.total
  FROM expenses e LEFT JOIN contacts c ON c.id = e.contact_id JOIN accounts a ON a.id = e.payment_account_id)`

const EXPENSE_LIST: ListSpec = {
  search: "number || ' ' || coalesce(contact_name, '') || ' ' || reference || ' ' || payment_account_name",
  sort: { date: 'date', number: 'number', contact: 'contact_name COLLATE NOCASE', total: 'total', account: 'payment_account_name COLLATE NOCASE' },
  defaultSort: '-date',
  facets: {},
}

/** Expenses, one page: `?q=&from=&to=&sort=&page=&size=`; `contactId` limits it to one payee. */
export function listExpenses(sql: SqlStorage, search: string, contactId: number | null = null): ListPage<ExpenseSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (contactId !== null) { where.push('contact_id = ?'); values.push(contactId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  return listPage<ExpenseSummary>(sql, SUMMARY, '*', EXPENSE_LIST, parseListQuery(params, EXPENSE_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
}

type HeaderRow = Omit<Expense, 'lines' | 'totals' | 'prices_include_tax'> & { prices_include_tax: number }

export function getExpense(sql: SqlStorage, id: number): Expense | null {
  const header = sql.exec<HeaderRow>(`SELECT s.id, s.number, s.contact_id, s.contact_name, s.date, s.payment_account_id, s.payment_account_name, s.reference, s.total,
      e.currency_code, e.exchange_rate, e.notes, e.prices_include_tax, e.subtotal, e.tax_total, e.version, e.created_at, cu.username AS created_by_name, e.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN expenses e ON e.id = s.id LEFT JOIN users cu ON cu.id = e.created_by LEFT JOIN users uu ON uu.id = e.updated_by WHERE s.id = ?`, id).toArray()[0]
  if (!header) return null
  const lines = readLines(sql, EXPENSE_LINES, id)
  return { ...header, prices_include_tax: header.prices_include_tax === 1, lines,
    totals: storedTotals(lines, { prices_include_tax: header.prices_include_tax === 1, discount_kind: 'percent', discount_value: 0, adjustment: 0 }) }
}

type Stored = { id: number; number: string; contact_id: number | null; date: string; version: number }
const storedExpense = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, contact_id, date, version FROM expenses WHERE id = ?', id).toArray()[0]

/**
 * Creates (`id` undefined) or updates an expense, posting its entries in the same write. Throws LedgerError; run inside
 * `posting(...)`. Refuses a stale version, a locked date, a payee that is not an active vendor, a payment account that
 * is not an active cash or bank account, and lines with an unknown or unusable account or tax rate.
 */
export function saveExpense(sql: SqlStorage, userId: number, input: ExpenseInput, id?: number): { expense: Expense } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedExpense(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Pengeluaran ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseDocumentDates(books, input.date, stored?.date, 'Pengeluaran')

  if (input.contactId !== null) {
    const payee = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
    if (!payee || payee.kind !== 'vendor') throw new LedgerError('Penerima tidak ditemukan.', 'contactId')
    if (!payee.active && stored?.contact_id !== input.contactId) throw new LedgerError('Penerima itu nonaktif.', 'contactId')
  }
  const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', input.paymentAccountId).toArray()[0]
  if (!account) throw new LedgerError('Akun tidak ditemukan.', 'paymentAccountId')
  if (!['cash', 'bank'].includes(accountType(account.type)?.key ?? '')) throw new LedgerError('Rekening pembayaran harus akun kas atau bank.', 'paymentAccountId')

  // A line is a quantity of one at the amount typed, so the shared totals (with the tax inside or on top) apply.
  const docLines: DocLineInput[] = input.lines.map((line) => ({ itemId: null, description: line.description, accountId: line.accountId, quantity: 1000, unitPrice: line.amount, discountRate: 0, taxRateId: line.taxRateId }))
  const lines = resolveLines(sql, docLines, EXPENSE_LINES, stored?.id, 'buy')
  const totals = totalsOf(lines, { pricesIncludeTax: input.pricesIncludeTax, discountKind: 'percent', discountValue: 0, adjustment: 0 })
  const taxAccounts = taxAccountsOf(sql, lines, 'buy')

  const number = claimNumber(sql, 'expense', 'expenses', input.number, stored ?? null)
  const header = [number, input.contactId, input.date, input.paymentAccountId, books.base_currency, input.reference, input.notes, input.pricesIncludeTax ? 1 : 0, totals.subtotal, totals.taxTotal, totals.total] as const
  const expenseId = stored
    ? (sql.exec(`UPDATE expenses SET number = ?, contact_id = ?, date = ?, payment_account_id = ?, currency_code = ?, reference = ?, notes = ?, prices_include_tax = ?, subtotal = ?, tax_total = ?, total = ?,
        updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`, ...header, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO expenses (number, contact_id, date, payment_account_id, currency_code, reference, notes, prices_include_tax, subtotal, tax_total, total, exchange_rate, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...header, userId, userId).one().id
  writeLines(sql, EXPENSE_LINES, expenseId, lines, totals)

  const entries = expenseEntries({ number, totals, lines, taxAccounts, accounts: { debit: input.paymentAccountId, discount: null, rounding: null } })
  try {
    postEntries(sql, { type: 'expense', id: expenseId, date: input.date, currency: books.base_currency, rate: '1' }, entries)
  } catch (error) {
    if (error instanceof LedgerError && error.field === 'entries.0.accountId') throw new LedgerError(error.message, 'paymentAccountId', error.status)
    throw lineFieldOf(error, entries.map((entry) => entry.line))
  }
  return { expense: getExpense(sql, expenseId)! }
}

/** Deletes an expense, its lines, and its entries. Refused (LedgerError) when its date is locked. */
export function deleteExpense(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedExpense(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Pengeluaran')
  unpostEntries(sql, { type: 'expense', id })
  sql.exec('DELETE FROM expense_lines WHERE expense_id = ?', id)
  sql.exec('DELETE FROM expenses WHERE id = ?', id)
  return { deleted: true }
}
