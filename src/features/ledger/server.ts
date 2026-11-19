// Runs inside the Db Durable Object. The books are shared by every signed-in account: there is no per-user ownership.
import type { Books, BooksState, Currency, FieldError, SetupInput } from './contract'
import { templateAccounts } from './templates'

// TODO(sync-main): use todayIn from '@/ui/period' once main's shared UI is merged here.
function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

type CurrencyRow = Omit<Currency, 'active'> & { active: number }

export function getBooks(sql: SqlStorage): Books | null {
  return sql.exec<Books>('SELECT base_currency, books_start_date, fiscal_start_month, timezone, lock_date, setup_at FROM ledger_books WHERE id = 1').toArray()[0] ?? null
}

export function listCurrencies(sql: SqlStorage): Currency[] {
  return sql.exec<CurrencyRow>('SELECT code, name, symbol, precision, active FROM currencies ORDER BY active DESC, code').toArray()
    .map((row) => ({ ...row, active: row.active === 1 }))
}

/** What every page needs first: the books (null before setup), the currencies, and today in the books' time zone. */
export function booksState(sql: SqlStorage, now = new Date()): BooksState {
  const books = getBooks(sql)
  return { books, currencies: listCurrencies(sql), today: todayIn(books?.timezone ?? 'Asia/Jakarta', now) }
}

/**
 * The setup wizard's one write: the books row, the chosen template's accounts with every system account, and the
 * base currency made active. Refused once the books exist. Nothing is written when any check fails.
 */
export function setupBooks(sql: SqlStorage, userId: number, input: SetupInput): { books: Books } | FieldError & { status: number } {
  if (getBooks(sql)) return { error: 'Pembukuan sudah disiapkan.', status: 409 }
  const currency = sql.exec<{ code: string }>('SELECT code FROM currencies WHERE code = ?', input.baseCurrency).toArray()[0]
  if (!currency) return { error: 'Mata uang tidak dikenal.', field: 'baseCurrency', status: 400 }

  sql.exec(`INSERT INTO ledger_books (id, base_currency, books_start_date, fiscal_start_month, timezone, setup_by) VALUES (1, ?, ?, ?, ?, ?)`,
    input.baseCurrency, input.booksStartDate, input.fiscalStartMonth, input.timezone, userId)
  sql.exec('UPDATE currencies SET active = 1 WHERE code = ?', input.baseCurrency)
  for (const account of templateAccounts(input.template)) {
    sql.exec('INSERT INTO accounts (code, name, type, system_key) VALUES (?, ?, ?, ?)', account.code, account.name, account.type, account.systemKey ?? null)
  }
  return { books: getBooks(sql)! }
}
