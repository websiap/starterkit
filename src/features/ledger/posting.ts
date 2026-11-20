// The only code that writes `ledger_entries` (ADR 0002). Other plugins call postEntries/unpostEntries from their
// server.ts inside one write method, wrapped in `posting(...)` so a refusal rolls back everything the method wrote.
// Runs inside the Db Durable Object.
import { accountType } from './account-types'
import { isDate, showDate, type FieldError } from './contract'
import { balanceInBase, parseRate } from './money'

/** The document that produces entries. `currency` and `rate` are the document's; `rate` is `'1'` in the base currency. */
export type PostSource = { type: string; id: number; date: string; currency: string; rate: string }
export type SourceRef = Pick<PostSource, 'type' | 'id'>
/** One line in the source currency's minor unit: debit or credit, never both. Lines of zero are not stored. */
export type PostEntry = {
  accountId: number
  debit: number
  credit: number
  memo?: string
  contactId?: number | null
  itemId?: number | null
  /** Thousandths. */
  quantity?: number | null
}

/** A posting refusal, in Indonesian, with the input field it is about (`date`, `entries.2.accountId`). */
export class LedgerError extends Error {
  /** `confirm`: the user may go ahead by confirming (a warning rather than a rule). */
  constructor(message: string, readonly field?: string, readonly status = 400, readonly confirm = false) {
    super(message)
    this.name = 'LedgerError'
  }
}

/**
 * Runs a write method's body in one transaction: its result, or, when it throws a LedgerError, the refusal as
 * `{ error, field, status }` with every write of the body rolled back. Other errors are thrown on.
 */
export function posting<T>(storage: DurableObjectStorage, run: () => T): T | FieldError & { status: number; confirm?: boolean } {
  try {
    return storage.transactionSync(run)
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error
    return { error: error.message, ...(error.field ? { field: error.field } : {}), status: error.status, ...(error.confirm ? { confirm: true } : {}) }
  }
}

type BooksRow = { base_currency: string; books_start_date: string; lock_date: string | null; base_precision: number }

function books(sql: SqlStorage): BooksRow {
  const row = sql.exec<BooksRow>(`SELECT b.base_currency, b.books_start_date, b.lock_date, c.precision AS base_precision
    FROM ledger_books b JOIN currencies c ON c.code = b.base_currency WHERE b.id = 1`).toArray()[0]
  if (!row) throw new LedgerError('Pembukuan belum disiapkan.', undefined, 409)
  return row
}

const isLocked = (date: string, lock: string | null) => lock !== null && date <= lock

/** Refuses when the source already has entries dated on or before the lock date. */
function refuseLockedEntries(sql: SqlStorage, ref: SourceRef, lock: string | null) {
  const oldest = sql.exec<{ date: string | null }>('SELECT min(date) AS date FROM ledger_entries WHERE source_type = ? AND source_id = ?', ref.type, ref.id).one().date
  if (oldest && isLocked(oldest, lock)) throw new LedgerError(`Transaksi bertanggal ${showDate(oldest)} sudah dikunci (tanggal kunci ${showDate(lock!)}).`, 'date')
}

const amountOk = (value: number) => Number.isSafeInteger(value) && value >= 0

type AccountRow = { id: number; type: string; active: number; children: number }

/** Receivable and payable lines say whose they are (R-LEDGER-3): a customer on the first, a vendor on the second. */
const CONTACT_ACCOUNTS: Record<string, { kind: string; who: string }> = {
  'accounts-receivable': { kind: 'customer', who: 'pelanggan' },
  'accounts-payable': { kind: 'vendor', who: 'pemasok' },
}

/**
 * Only stock posts to an account of type Persediaan (ADR 0004): an entry for an inventory item whose inventory account
 * it is (a bill's line, a cost entry, an adjustment, opening stock). A source that already has an entry on the account
 * keeps it, so a journal or document from before F7 can still be edited.
 */
function mayPostInventory(sql: SqlStorage, source: PostSource, accountId: number, itemId: number | null): boolean {
  if (itemId !== null && sql.exec("SELECT 1 FROM items WHERE id = ? AND kind = 'inventory' AND inventory_account_id = ?", itemId, accountId).toArray().length) return true
  return sql.exec('SELECT 1 FROM ledger_entries WHERE source_type = ? AND source_id = ? AND account_id = ?', source.type, source.id, accountId).toArray().length > 0
}

/**
 * Writes a source's entries, replacing any it had. Refuses (LedgerError, nothing written) a date before the books
 * start or on or before the lock date, a source whose current entries are locked, an unknown currency or rate (the
 * base currency only at `'1'`), a negative, fractional, or two-sided line, an unknown, inactive, or header account,
 * and lines whose debits and credits differ. Amounts are converted with money.ts; the base amounts balance too.
 */
export function postEntries(sql: SqlStorage, source: PostSource, entries: readonly PostEntry[]): void {
  const { base_currency, books_start_date, lock_date, base_precision } = books(sql)
  if (!isDate(source.date)) throw new LedgerError('Tanggal tidak valid.', 'date')
  if (source.date < books_start_date) throw new LedgerError(`Tanggal sebelum tanggal mulai pembukuan (${showDate(books_start_date)}).`, 'date')
  if (isLocked(source.date, lock_date)) throw new LedgerError(`Tanggal ${showDate(source.date)} sudah dikunci (tanggal kunci ${showDate(lock_date!)}).`, 'date')
  refuseLockedEntries(sql, source, lock_date)

  const currency = sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', source.currency).toArray()[0]
  if (!currency) throw new LedgerError('Mata uang tidak dikenal.', 'currency')
  const rate = parseRate(source.rate)
  if (!rate) throw new LedgerError('Kurs tidak valid.', 'rate')
  if (source.currency === base_currency && rate !== '1') throw new LedgerError('Kurs mata uang dasar harus 1.', 'rate')

  const lines = entries.map((entry, index) => ({ ...entry, lineNo: index + 1, index }))
  for (const line of lines) {
    if (!amountOk(line.debit)) throw new LedgerError('Debit harus bilangan bulat tidak negatif.', `entries.${line.index}.debit`)
    if (!amountOk(line.credit)) throw new LedgerError('Kredit harus bilangan bulat tidak negatif.', `entries.${line.index}.credit`)
    if (line.debit > 0 && line.credit > 0) throw new LedgerError('Satu baris hanya boleh berisi debit atau kredit.', `entries.${line.index}.credit`)
  }
  const kept = lines.filter((line) => line.debit > 0 || line.credit > 0)
  for (const line of kept) {
    const account = sql.exec<AccountRow>('SELECT id, type, active, EXISTS (SELECT 1 FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE id = ?', line.accountId).toArray()[0]
    const field = `entries.${line.index}.accountId`
    if (!account) throw new LedgerError('Akun tidak ditemukan.', field)
    if (account.active !== 1) throw new LedgerError('Akun tidak aktif.', field)
    if (account.children) throw new LedgerError('Akun induk tidak bisa dipakai untuk transaksi; pilih sub-akunnya.', field)
    if (account.type === 'inventory' && !mayPostInventory(sql, source, line.accountId, line.itemId ?? null)) {
      throw new LedgerError('Akun persediaan hanya dipakai oleh stok barang persediaan. Pakai penyesuaian stok atau saldo awal persediaan.', field)
    }
    const needs = CONTACT_ACCOUNTS[account.type]
    const contactField = `entries.${line.index}.contactId`
    if (line.contactId == null) {
      if (needs) throw new LedgerError(`Baris akun ${accountType(account.type)!.label} wajib mencantumkan ${needs.who}.`, contactField)
    } else {
      const contact = sql.exec<{ kind: string }>('SELECT kind FROM contacts WHERE id = ?', line.contactId).toArray()[0]
      if (!contact) throw new LedgerError('Kontak tidak ditemukan.', contactField)
      if (needs && contact.kind !== needs.kind) throw new LedgerError(`Akun ${accountType(account.type)!.label} hanya untuk ${needs.who}.`, contactField)
    }
  }
  const debit = kept.reduce((sum, line) => sum + line.debit, 0)
  const credit = kept.reduce((sum, line) => sum + line.credit, 0)
  if (debit !== credit) throw new LedgerError(`Debit dan kredit tidak seimbang (selisih ${Math.abs(debit - credit)}).`, 'entries')

  let converted
  try {
    converted = balanceInBase(kept, rate, currency.precision, base_precision)
  } catch (error) {
    if (error instanceof RangeError) throw new LedgerError(error.message, 'entries')
    throw error
  }

  sql.exec('DELETE FROM ledger_entries WHERE source_type = ? AND source_id = ?', source.type, source.id)
  const postedAt = new Date().toISOString()
  for (const line of converted) {
    sql.exec(`INSERT INTO ledger_entries (source_type, source_id, line_no, date, account_id, contact_id, item_id, quantity,
        debit, credit, fx_debit, fx_credit, currency_code, exchange_rate, memo, posted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    source.type, source.id, line.lineNo, source.date, line.accountId, line.contactId ?? null, line.itemId ?? null, line.quantity ?? null,
    line.baseDebit, line.baseCredit, line.debit, line.credit, source.currency, rate, line.memo ?? '', postedAt)
  }
}

/** Removes a source's entries. Refused (LedgerError) when any of them is dated on or before the lock date. */
export function unpostEntries(sql: SqlStorage, ref: SourceRef): void {
  refuseLockedEntries(sql, ref, books(sql).lock_date)
  sql.exec('DELETE FROM ledger_entries WHERE source_type = ? AND source_id = ?', ref.type, ref.id)
}
