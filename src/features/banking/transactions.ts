// Cash and bank transactions: the rules and SQL. Runs inside the Db Durable Object. A transaction is posted at once (no
// drafts): money in, money out, a transfer between two cash or bank accounts, an owner's contribution, or an owner's
// drawing. Everything is one write run inside `posting(...)`, so a refusal undoes the row and its number.
import { accountType } from '@/features/ledger/account-types'
import { NOT_SET_UP, isDate, showDate } from '@/features/ledger/contract'
import { refuseDocumentDates } from '@/features/ledger/documents-server'
import { claimNumber } from '@/features/ledger/numbering'
import { LedgerError, postEntries, unpostEntries } from '@/features/ledger/posting'
import { getBooks } from '@/features/ledger/server'
import type { ListPage } from '@/features/list/contract'
import { formatNumber } from '@/ui/number'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { transactionEntries } from './bank-entries'
import { EFFECTIVE_STATUS } from './statement-sql'
import { KIND_LABELS, TRANSACTION_KINDS, type BankAccountCard, type BankingHit, type BankTransaction, type BankTransactionInput, type BankTransactionSummary, type TransactionKind } from './contract'

const missing = () => new LedgerError('Transaksi tidak ditemukan.', undefined, 404)

const SUMMARY = `(SELECT t.id, t.number, t.kind, t.date, t.account_id, a.code || ' ' || a.name AS account_name, t.counter_account_id, o.code || ' ' || o.name AS counter_account_name,
    t.contact_id, c.display_name AS contact_name, t.amount, t.reference, t.memo
  FROM bank_transactions t JOIN accounts a ON a.id = t.account_id JOIN accounts o ON o.id = t.counter_account_id LEFT JOIN contacts c ON c.id = t.contact_id)`

const TRANSACTION_LIST: ListSpec = {
  search: "number || ' ' || reference || ' ' || memo || ' ' || coalesce(contact_name, '') || ' ' || counter_account_name",
  sort: { date: 'date', number: 'number', amount: 'amount', account: 'account_name COLLATE NOCASE' },
  defaultSort: '-date',
  facets: { kind: { column: 'kind', values: Object.fromEntries(TRANSACTION_KINDS.map((kind) => [kind, kind])) } },
}

/** Transactions, one page: `?q=&kind=&from=&to=&sort=&page=&size=`; `accountId` keeps those that move that account (either side of a transfer). */
export function listTransactions(sql: SqlStorage, search: string, accountId: number | null = null): ListPage<BankTransactionSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  if (accountId !== null) { where.push('(account_id = ? OR (kind = \'transfer\' AND counter_account_id = ?))'); values.push(accountId, accountId) }
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  return listPage<BankTransactionSummary>(sql, SUMMARY, '*', TRANSACTION_LIST, parseListQuery(params, TRANSACTION_LIST), where.length ? { where: where.join(' AND '), params: values } : undefined)
}

export function getTransaction(sql: SqlStorage, id: number): BankTransaction | null {
  return sql.exec<BankTransaction>(`SELECT s.*, t.currency_code, t.exchange_rate, t.version, t.created_at, cu.username AS created_by_name, t.updated_at, uu.username AS updated_by_name
    FROM ${SUMMARY} s JOIN bank_transactions t ON t.id = s.id LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users uu ON uu.id = t.updated_by WHERE s.id = ?`, id).toArray()[0] ?? null
}

type Stored = { id: number; number: string; kind: TransactionKind; date: string; contact_id: number | null; version: number }
const storedTransaction = (sql: SqlStorage, id: number) => sql.exec<Stored>('SELECT id, number, kind, date, contact_id, version FROM bank_transactions WHERE id = ?', id).toArray()[0]

const CASH_OR_BANK = ['cash', 'bank']
// Receivables and payables move only through documents (the aging is rebuilt from them), and money between two cash or
// bank accounts is a transfer.
const NOT_A_COUNTER = ['accounts-receivable', 'accounts-payable', 'cash', 'bank', 'inventory']

/** Refuses an account that the kind cannot use on that side. Activity and header accounts are posting's to refuse. */
function refuseAccounts(sql: SqlStorage, input: BankTransactionInput): void {
  const typeOf = (id: number) => sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', id).toArray()[0]?.type
  const own = typeOf(input.accountId)
  if (own === undefined) throw new LedgerError('Akun tidak ditemukan.', 'accountId')
  if (!CASH_OR_BANK.includes(own)) throw new LedgerError(input.kind === 'transfer' ? 'Akun asal harus akun kas atau bank.' : 'Pilih akun kas atau bank.', 'accountId')
  const counter = typeOf(input.counterAccountId)
  if (counter === undefined) throw new LedgerError('Akun tidak ditemukan.', 'counterAccountId')
  if (input.kind === 'transfer') {
    if (!CASH_OR_BANK.includes(counter)) throw new LedgerError('Akun tujuan harus akun kas atau bank.', 'counterAccountId')
    if (input.counterAccountId === input.accountId) throw new LedgerError('Akun tujuan harus berbeda dari akun asal.', 'counterAccountId')
    return
  }
  if (input.kind === 'owner_contribution' || input.kind === 'owner_drawing') {
    if (accountType(counter)?.root !== 'equity') throw new LedgerError(`${KIND_LABELS[input.kind]} harus memakai akun ekuitas.`, 'counterAccountId')
    return
  }
  refuseMoneyCounter(counter)
}

/** Refuses a counter account type that plain money in or out cannot use (also what a bank rule may categorize to). */
export function refuseMoneyCounter(counterType: string): void {
  if (!NOT_A_COUNTER.includes(counterType)) return
  const why = counterType === 'accounts-receivable' || counterType === 'accounts-payable'
    ? `Akun ${accountType(counterType)!.label.toLowerCase()} tidak bisa dipakai di sini. Pakai pembayaran diterima atau pembayaran tagihan.`
    : counterType === 'inventory' ? 'Akun persediaan hanya dipakai oleh stok. Pakai tagihan pembelian atau penyesuaian stok.'
    : 'Pindah uang antar akun kas atau bank memakai transfer.'
  throw new LedgerError(why, 'counterAccountId')
}

/**
 * Creates (`id` undefined) or updates a transaction, posting its entries in the same write. Throws LedgerError; run
 * inside `posting(...)`. Refuses a stale version, a change of kind, a locked date, accounts the kind cannot use, and an
 * unknown or (when newly chosen) inactive contact.
 */
export function saveTransaction(sql: SqlStorage, userId: number, input: BankTransactionInput, id?: number): { transaction: BankTransaction } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? undefined : storedTransaction(sql, id)
  if (id !== undefined && !stored) throw missing()
  if (stored && input.version !== stored.version) throw new LedgerError('Transaksi ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  if (stored && stored.kind !== input.kind) throw new LedgerError('Jenis transaksi tidak bisa diganti. Hapus lalu buat yang baru.', 'kind')
  refuseDocumentDates(books, input.date, stored?.date, 'Transaksi')
  refuseAccounts(sql, input)
  if (input.contactId !== null) {
    const contact = sql.exec<{ active: number }>('SELECT active FROM contacts WHERE id = ?', input.contactId).toArray()[0]
    if (!contact) throw new LedgerError('Kontak tidak ditemukan.', 'contactId')
    if (!contact.active && stored?.contact_id !== input.contactId) throw new LedgerError('Kontak itu nonaktif.', 'contactId')
  }

  const number = claimNumber(sql, 'bank_transaction', 'bank_transactions', input.number, stored ?? null)
  const values = [number, input.date, input.accountId, input.counterAccountId, input.contactId, input.amount, books.base_currency, input.reference, input.memo] as const
  const transactionId = stored
    ? (sql.exec(`UPDATE bank_transactions SET number = ?, date = ?, account_id = ?, counter_account_id = ?, contact_id = ?, amount = ?, currency_code = ?, reference = ?, memo = ?,
        updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`, ...values, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO bank_transactions (number, date, account_id, counter_account_id, contact_id, amount, currency_code, reference, memo, kind, exchange_rate, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '1', ?, ?) RETURNING id`, ...values, input.kind, userId, userId).one().id

  try {
    postEntries(sql, { type: 'bank_transaction', id: transactionId, date: input.date, currency: books.base_currency, rate: '1' },
      transactionEntries({ kind: input.kind, number, accountId: input.accountId, counterAccountId: input.counterAccountId, amount: input.amount, memo: input.memo }))
  } catch (error) {
    if (error instanceof LedgerError && error.field?.startsWith('entries.')) {
      throw new LedgerError(error.message, error.field.startsWith('entries.0.') ? 'accountId' : 'counterAccountId', error.status)
    }
    throw error
  }
  return { transaction: getTransaction(sql, transactionId)! }
}

/** Deletes a transaction and its entries. Refused (LedgerError) when its date is locked. */
export function deleteTransaction(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = storedTransaction(sql, id)
  if (!books || !stored) throw missing()
  if (books.lock_date && stored.date <= books.lock_date) refuseDocumentDates(books, stored.date, stored.date, 'Transaksi')
  unpostEntries(sql, { type: 'bank_transaction', id })
  sql.exec('DELETE FROM bank_transactions WHERE id = ?', id)
  // A statement line categorized into it is new again.
  sql.exec("UPDATE statement_lines SET status = 'new', source_type = NULL, source_id = NULL, rule_id = NULL WHERE source_type = 'bank_transaction' AND source_id = ?", id)
  return { deleted: true }
}

/** Every cash and bank account with its balance (all entries) and its statement's state, active ones first, then by code. */
export function bankAccounts(sql: SqlStorage): BankAccountCard[] {
  return sql.exec<Omit<BankAccountCard, 'active'> & { active: number }>(`SELECT a.id, a.code, a.name, a.type, a.active,
      coalesce((SELECT sum(e.debit - e.credit) FROM ledger_entries e WHERE e.account_id = a.id), 0) AS balance,
      (SELECT count(*) FROM statement_lines e WHERE e.account_id = a.id AND ${EFFECTIVE_STATUS} = 'new') AS new_lines,
      (SELECT s.balance FROM statement_lines s WHERE s.account_id = a.id AND s.balance IS NOT NULL ORDER BY s.date DESC, s.id DESC LIMIT 1) AS statement_balance,
      (SELECT s.date FROM statement_lines s WHERE s.account_id = a.id AND s.balance IS NOT NULL ORDER BY s.date DESC, s.id DESC LIMIT 1) AS statement_date
    FROM accounts a WHERE a.type IN ('cash', 'bank') AND NOT EXISTS (SELECT 1 FROM accounts c WHERE c.parent_id = a.id)
    ORDER BY a.active DESC, a.code`).toArray().map((row) => ({ ...row, active: row.active === 1 }))
}

const SEARCH_LIMIT = 4

/** Transactions whose number, reference, memo, or contact matches, newest first, for the command palette. */
export function searchBanking(sql: SqlStorage, query: string): BankingHit[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const books = getBooks(sql)
  const decimals = books ? sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', books.base_currency).toArray()[0]?.precision ?? 0 : 0
  return sql.exec<{ id: number; number: string; kind: TransactionKind; date: string; amount: number; memo: string; contact: string | null }>(
    `SELECT t.id, t.number, t.kind, t.date, t.amount, t.memo, c.display_name AS contact FROM bank_transactions t LEFT JOIN contacts c ON c.id = t.contact_id
      WHERE t.number LIKE ?1 ESCAPE '\\' OR t.reference LIKE ?1 ESCAPE '\\' OR t.memo LIKE ?1 ESCAPE '\\' OR c.display_name LIKE ?1 ESCAPE '\\'
      ORDER BY t.date DESC, t.id DESC LIMIT ${SEARCH_LIMIT}`, like).toArray()
    .map((row) => ({ kind: 'bank_transaction', id: row.id, label: row.number,
      description: [KIND_LABELS[row.kind], row.contact, row.memo, showDate(row.date), formatNumber(row.amount, { decimals })].filter(Boolean).join(' · ') }))
}
