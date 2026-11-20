// Runs inside the Db Durable Object. The books are shared by every signed-in account: there is no per-user ownership.
import { todayIn } from '@/ui/period'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { claimNumber } from './numbering'
import { LedgerError, postEntries, unpostEntries, type PostEntry } from './posting'
import { accountType, findAccountType } from './account-types'
import { isDate, NO_LEDGER_FILTER, NOT_SET_UP, showDate, type Account, type AccountEntries, type AccountInput, type AccountImportRecord, type AccountUpdate, type Books, type ImportIssue, type Journal, type JournalInput, type JournalLine, type JournalSummary, type LockInput, type LockState, type OpeningBalances, type OpeningContact, type OpeningInput, type OpeningLine, type SourceEntry, type GeneralLedger, type JournalReport, type LedgerFilter, type ReportPeriod, type TrialBalance, type BooksState, type BooksUpdate, type SearchHit, type Currency, type FieldError, type Refusal, type SetupInput } from './contract'
import { templateAccounts } from './templates'

type CurrencyRow = Omit<Currency, 'active'> & { active: number }

export function getBooks(sql: SqlStorage): Books | null {
  return sql.exec<Books>('SELECT base_currency, books_start_date, fiscal_start_month, timezone, lock_date, setup_at FROM ledger_books WHERE id = 1').toArray()[0] ?? null
}

export function listCurrencies(sql: SqlStorage): Currency[] {
  return sql.exec<CurrencyRow>('SELECT code, name, symbol, precision, active FROM currencies ORDER BY active DESC, code').toArray()
    .map((row) => ({ ...row, active: row.active === 1 }))
}

/** Whether anything is recorded: a journal (even a draft, which keeps its currency) or an entry. */
const booksInUse = (sql: SqlStorage) => sql.exec('SELECT 1 FROM journals UNION ALL SELECT 1 FROM ledger_entries LIMIT 1').toArray().length > 0

/** What every page needs first: the books (null before setup), the currencies, and today in the books' time zone. */
export function booksState(sql: SqlStorage, now = new Date()): BooksState {
  const books = getBooks(sql)
  return { books, currencies: listCurrencies(sql), today: todayIn(books?.timezone ?? 'Asia/Jakarta', now), inUse: booksInUse(sql) }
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

// ---- Chart of accounts ----

type AccountRow = Omit<Account, 'active'> & { active: number }

const ACCOUNT_SELECT = `SELECT a.id, a.code, a.name, a.type, a.parent_id, a.description, a.active, a.system_key, a.currency_code, a.version,
    coalesce((SELECT sum(e.debit - e.credit) FROM ledger_entries e WHERE e.account_id = a.id), 0) AS balance,
    (SELECT count(*) FROM ledger_entries e WHERE e.account_id = a.id) AS entries,
    (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children
  FROM accounts a`

const toAccount = (row: AccountRow): Account => ({ ...row, active: row.active === 1 })

/** Every account, by code, with its balance. A chart has hundreds of accounts at most: the client builds the tree. */
export function listAccounts(sql: SqlStorage): Account[] {
  return sql.exec<AccountRow>(`${ACCOUNT_SELECT} ORDER BY a.code COLLATE NOCASE`).toArray().map(toAccount)
}

export function getAccount(sql: SqlStorage, id: number): Account | null {
  const row = sql.exec<AccountRow>(`${ACCOUNT_SELECT} WHERE a.id = ?`, id).toArray()[0]
  return row ? toAccount(row) : null
}

const missingAccount: Refusal = { error: 'Akun tidak ditemukan.', status: 404 }

/** Stock posts to the account again on a recompute: an item with movements names it as its inventory or cost-of-goods-sold account, an adjustment posts against it, or it is the chosen adjustment account. */
const stockAccount = (sql: SqlStorage, id: number) => sql.exec<{ used: number }>(`SELECT EXISTS (SELECT 1 FROM items i WHERE (i.inventory_account_id = ?1 OR i.cogs_account_id = ?1) AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_id = i.id))
  OR EXISTS (SELECT 1 FROM inventory_adjustments a WHERE a.account_id = ?1) OR EXISTS (SELECT 1 FROM inventory_accounts s WHERE s.adjustment_account_id = ?1) AS used`, id).one().used === 1
const rootOf = (type: string) => accountType(type)?.root

/**
 * The rules an account form must meet, or null: a unique code; a name unique under its parent; a parent of the same
 * root type that has no entries of its own and is not the account or one of its sub-accounts. For an existing
 * account: a system account keeps its type, and one with entries or sub-accounts keeps its root type.
 */
function accountRefusal(sql: SqlStorage, input: AccountInput, existing: Account | null): Refusal | null {
  const id = existing?.id ?? 0
  if (sql.exec('SELECT 1 FROM accounts WHERE code = ? COLLATE NOCASE AND id != ?', input.code, id).toArray().length) return { error: `Kode ${input.code} sudah dipakai akun lain.`, field: 'code', status: 400 }
  if (existing) {
    if (existing.system_key && input.type !== existing.type) return { error: 'Tipe akun sistem tidak bisa diubah.', field: 'type', status: 400 }
    if (input.type !== existing.type && stockAccount(sql, existing.id)) return { error: 'Akun ini dipakai persediaan (barang yang sudah punya stok, atau penyesuaian stok), jadi tipenya tidak bisa diubah.', field: 'type', status: 400 }
    if (rootOf(input.type) !== rootOf(existing.type)) {
      if (existing.entries > 0) return { error: 'Akun yang sudah punya transaksi tidak bisa pindah kelompok (Aset, Liabilitas, Ekuitas, Pendapatan, Beban).', field: 'type', status: 400 }
      if (existing.children > 0) return { error: 'Akun induk tidak bisa pindah kelompok selama punya sub-akun.', field: 'type', status: 400 }
    }
  }
  if (input.parentId !== null) {
    const parent = getAccount(sql, input.parentId)
    if (!parent) return { error: 'Akun induk tidak ditemukan.', field: 'parentId', status: 400 }
    if (rootOf(parent.type) !== rootOf(input.type)) return { error: 'Akun induk harus satu kelompok dengan akun ini.', field: 'parentId', status: 400 }
    if (parent.entries > 0) return { error: `Akun ${parent.code} sudah punya transaksi, jadi tidak bisa menjadi akun induk.`, field: 'parentId', status: 400 }
    if (existing) {
      for (let at: number | null = parent.id; at !== null;) {
        if (at === existing.id) return { error: 'Akun induk tidak boleh akun ini sendiri atau sub-akunnya.', field: 'parentId', status: 400 }
        at = sql.exec<{ parent_id: number | null }>('SELECT parent_id FROM accounts WHERE id = ?', at).one().parent_id
      }
    }
  }
  if (sql.exec('SELECT 1 FROM accounts WHERE parent_id IS ? AND name = ? COLLATE NOCASE AND id != ?', input.parentId, input.name, id).toArray().length) {
    return { error: `Nama ${input.name} sudah dipakai di bawah induk yang sama.`, field: 'name', status: 400 }
  }
  return null
}

export function createAccount(sql: SqlStorage, input: AccountInput): { account: Account } | Refusal {
  if (!getBooks(sql)) return NOT_SET_UP
  const refusal = accountRefusal(sql, input, null)
  if (refusal) return refusal
  const { id } = sql.exec<{ id: number }>('INSERT INTO accounts (code, name, type, parent_id, description) VALUES (?, ?, ?, ?, ?) RETURNING id',
    input.code, input.name, input.type, input.parentId, input.description).one()
  return { account: getAccount(sql, id)! }
}

/** Saves an account form. A stale `version` (someone else saved first) answers 409. */
export function updateAccount(sql: SqlStorage, id: number, input: AccountUpdate): { account: Account } | Refusal {
  const existing = getAccount(sql, id)
  if (!existing) return missingAccount
  if (existing.version !== input.version) return { error: 'Akun ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', status: 409 }
  const refusal = accountRefusal(sql, input, existing)
  if (refusal) return refusal
  sql.exec(`UPDATE accounts SET code = ?, name = ?, type = ?, parent_id = ?, description = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    input.code, input.name, input.type, input.parentId, input.description, id)
  return { account: getAccount(sql, id)! }
}

/**
 * Activates or deactivates an account. A system account stays active. Deactivating one with a balance other than
 * zero is refused with `confirm: true` until the caller confirms.
 */
export function setAccountActive(sql: SqlStorage, id: number, active: boolean, confirmed: boolean): { account: Account } | Refusal {
  const account = getAccount(sql, id)
  if (!account) return missingAccount
  if (!active && account.system_key) return { error: 'Akun sistem tidak bisa dinonaktifkan.', status: 400 }
  if (!active && stockAccount(sql, id)) return { error: 'Akun ini dipakai persediaan (barang yang sudah punya stok, atau penyesuaian stok), jadi tidak bisa dinonaktifkan.', status: 400 }
  if (!active && account.balance !== 0 && !confirmed) return { error: 'Akun ini masih punya saldo. Tetap nonaktifkan?', status: 409, confirm: true }
  sql.exec(`UPDATE accounts SET active = ?, version = version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, active ? 1 : 0, id)
  return { account: getAccount(sql, id)! }
}

// Every column outside ledger_entries that points at an account (drafts, items, tax rates). Plugin settings that
// clear themselves (ON DELETE SET NULL) are left out. Later plugins extend it.
const ACCOUNT_REFERENCES: readonly (readonly [table: string, column: string])[] = [
  ['journal_lines', 'account_id'],
  ['items', 'sell_account_id'],
  ['items', 'cost_account_id'],
  ['items', 'inventory_account_id'],
  ['items', 'cogs_account_id'],
  ['tax_rates', 'output_account_id'],
  ['tax_rates', 'input_account_id'],
  ['invoice_lines', 'account_id'],
  ['estimate_lines', 'account_id'],
  ['sales_receipt_lines', 'account_id'],
  ['credit_note_lines', 'account_id'],
  ['payments_received', 'deposit_account_id'],
  ['payments_received', 'fee_account_id'],
  ['sales_receipts', 'deposit_account_id'],
  ['credit_note_refunds', 'account_id'],
  ['invoice_write_offs', 'account_id'],
  ['bill_lines', 'account_id'],
  ['vendor_credit_lines', 'account_id'],
  ['expense_lines', 'account_id'],
  ['payments_made', 'payment_account_id'],
  ['payments_made', 'fee_account_id'],
  ['expenses', 'payment_account_id'],
  ['vendor_credit_refunds', 'account_id'],
  ['bank_transactions', 'account_id'],
  ['bank_transactions', 'counter_account_id'],
  ['bank_rules', 'account_id'],
  ['bank_rules', 'counter_account_id'],
  ['reconciliations', 'account_id'],
  ['inventory_adjustments', 'account_id'],
]
// One EXISTS per column (SQLite here allows only a few terms in a compound SELECT, so no UNION).
const ACCOUNT_REFERENCED = `SELECT ${ACCOUNT_REFERENCES.map(([table, column]) => `EXISTS (SELECT 1 FROM ${table} WHERE ${column} = ?1)`).join(' OR ')} AS used`
const accountReferenced = (sql: SqlStorage, id: number) => sql.exec<{ used: number }>(ACCOUNT_REFERENCED, id).one().used === 1

/** Deletes an account that is not a system account and has no entries, no sub-accounts, and nothing else pointing at it. */
export function deleteAccount(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const account = getAccount(sql, id)
  if (!account) return missingAccount
  if (account.system_key) return { error: 'Akun sistem tidak bisa dihapus.', status: 400 }
  if (account.entries > 0) return { error: 'Akun yang sudah punya transaksi tidak bisa dihapus. Nonaktifkan saja.', status: 400 }
  if (account.children > 0) return { error: 'Hapus atau pindahkan sub-akunnya terlebih dahulu.', status: 400 }
  if (accountReferenced(sql, id)) return { error: 'Akun ini masih dipakai di dokumen, barang, atau tarif pajak. Nonaktifkan saja.', status: 400 }
  sql.exec('DELETE FROM accounts WHERE id = ?', id)
  return { deleted: true }
}

/** An account's entries from `from` to `to` (both optional), oldest first, one page, with running balances. */
export function accountEntries(sql: SqlStorage, id: number, query: { from: string | null; to: string | null; page: number; size: number }): AccountEntries | Refusal {
  if (!getAccount(sql, id)) return missingAccount
  const from = query.from ?? '0000-00-00'
  const to = query.to ?? '9999-99-99'
  const opening = sql.exec<{ n: number }>('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE account_id = ? AND date < ?', id, from).one().n
  const { total, movement } = sql.exec<{ total: number; movement: number }>('SELECT count(*) AS total, coalesce(sum(debit - credit), 0) AS movement FROM ledger_entries WHERE account_id = ? AND date BETWEEN ? AND ?', id, from, to).one()
  const items = sql.exec<AccountEntries['items'][number]>(`SELECT * FROM (
      SELECT id, date, source_type, source_id, line_no, memo, debit, credit,
        ? + sum(debit - credit) OVER (ORDER BY date, id ROWS UNBOUNDED PRECEDING) AS balance
      FROM ledger_entries WHERE account_id = ? AND date BETWEEN ? AND ?
    ) ORDER BY date, id LIMIT ? OFFSET ?`, opening, id, from, to, query.size, (query.page - 1) * query.size).toArray()
  return { opening, closing: opening + movement, items, total, page: query.page, size: query.size }
}

// ---- Accounts paste import ----

const CODE = /^[\w.\-/]{1,20}$/
type PlannedAccount = { row: number; code: string; name: string; type: string; description: string; parentId: number | null; parentRow: number | null }

/**
 * Checks pasted accounts against each other and the chart. Only new accounts: a code already in the chart is an
 * issue. A parent code names an account of the chart or another pasted row (any order). The plan lists the rows
 * parents first.
 */
function planAccountsImport(sql: SqlStorage, records: readonly AccountImportRecord[]): { issues: ImportIssue[]; plan: PlannedAccount[] } {
  const issues: ImportIssue[] = []
  const flag = (row: number, field: string, message: string) => { if (!issues.some((issue) => issue.row === row && issue.field === field)) issues.push({ row, field, message }) }
  const rows = records.map((record, row) => ({ row, code: record.code.trim(), name: record.name.trim(), typeText: record.type.trim(), parent: record.parent.trim(), description: record.description.trim() }))
  const existing = new Map(sql.exec<{ id: number; code: string; type: string; parent_id: number | null; entries: number }>(
    'SELECT a.id, a.code, a.type, a.parent_id, EXISTS (SELECT 1 FROM ledger_entries e WHERE e.account_id = a.id) AS entries FROM accounts a').toArray()
    .map((account) => [account.code.toLowerCase(), account]))
  const pasted = new Map<string, number>()

  const types = rows.map((row) => findAccountType(row.typeText))
  for (const row of rows) {
    if (!CODE.test(row.code)) flag(row.row, 'code', 'Kode 1–20 karakter: huruf, angka, titik, strip, garis miring.')
    else if (existing.has(row.code.toLowerCase())) flag(row.row, 'code', `Kode ${row.code} sudah ada di daftar akun.`)
    else if (pasted.has(row.code.toLowerCase())) flag(row.row, 'code', `Kode ${row.code} dobel dengan baris ${pasted.get(row.code.toLowerCase())! + 1} tempelan.`)
    else pasted.set(row.code.toLowerCase(), row.row)
    if (row.name.length < 1 || row.name.length > 120) flag(row.row, 'name', 'Nama wajib, maks. 120 karakter.')
    if (!types[row.row]) flag(row.row, 'type', `Tipe "${row.typeText}" tidak dikenal. Contoh: Kas, Bank, Piutang Usaha, Beban.`)
    if (row.description.length > 500) flag(row.row, 'description', 'Keterangan maks. 500 karakter.')
  }

  const plan: PlannedAccount[] = rows.map((row) => ({ row: row.row, code: row.code, name: row.name, type: types[row.row]?.key ?? '', description: row.description, parentId: null, parentRow: null }))
  for (const row of rows) {
    if (!row.parent) continue
    const key = row.parent.toLowerCase()
    const root = types[row.row]?.root
    if (key === row.code.toLowerCase()) { flag(row.row, 'parent', 'Akun induk tidak boleh akun itu sendiri.'); continue }
    const parentRow = pasted.get(key)
    const parentAccount = existing.get(key)
    if (parentRow !== undefined) {
      if (root && types[parentRow] && types[parentRow]!.root !== root) flag(row.row, 'parent', `Induk ${row.parent} beda kelompok.`)
      plan[row.row]!.parentRow = parentRow
    } else if (parentAccount) {
      if (root && accountType(parentAccount.type)?.root !== root) flag(row.row, 'parent', `Induk ${row.parent} beda kelompok.`)
      else if (parentAccount.entries) flag(row.row, 'parent', `Akun ${row.parent} sudah punya transaksi, jadi tidak bisa menjadi induk.`)
      plan[row.row]!.parentId = parentAccount.id
    } else flag(row.row, 'parent', `Akun induk ${row.parent} tidak ditemukan.`)
  }
  for (const item of plan) {
    const seen = new Set<number>()
    for (let at: number | null = item.row; at !== null; at = plan[at]!.parentRow) {
      if (seen.has(at)) { flag(item.row, 'parent', 'Induk saling merujuk (berputar).'); break }
      seen.add(at)
    }
  }

  const taken = new Set(sql.exec<{ parent_id: number | null; name: string }>('SELECT parent_id, name FROM accounts').toArray().map((a) => `db:${a.parent_id ?? 'top'}:${a.name.toLowerCase()}`))
  for (const item of plan) {
    if (!item.name) continue
    const key = item.parentRow !== null ? `row:${item.parentRow}:${item.name.toLowerCase()}` : `db:${item.parentId ?? 'top'}:${item.name.toLowerCase()}`
    if (taken.has(key)) flag(item.row, 'name', `Nama ${item.name} sudah dipakai di bawah induk yang sama.`)
    taken.add(key)
  }

  const ordered: PlannedAccount[] = []
  const placed = new Set<number>()
  const place = (item: PlannedAccount, depth = 0) => {
    if (placed.has(item.row) || depth > plan.length) return
    if (item.parentRow !== null) place(plan[item.parentRow]!, depth + 1)
    placed.add(item.row)
    ordered.push(item)
  }
  plan.forEach((item) => place(item))
  return { issues: issues.sort((a, b) => a.row - b.row), plan: ordered }
}

export function previewAccountsImport(sql: SqlStorage, records: readonly AccountImportRecord[]): { issues: ImportIssue[] } {
  return { issues: planAccountsImport(sql, records).issues }
}

/** Adds every pasted account, or none when any row has an issue (400 with the issues). */
export function commitAccountsImport(storage: DurableObjectStorage, records: readonly AccountImportRecord[]): { created: number } | Refusal & { issues: ImportIssue[] } {
  const sql = storage.sql
  if (!getBooks(sql)) return { ...NOT_SET_UP, issues: [] }
  const { issues, plan } = planAccountsImport(sql, records)
  if (issues.length) return { error: 'Perbaiki baris yang ditandai, lalu impor lagi.', status: 400, issues }
  storage.transactionSync(() => {
    const ids = new Map<number, number>()
    for (const item of plan) {
      const parentId = item.parentRow !== null ? ids.get(item.parentRow)! : item.parentId
      ids.set(item.row, sql.exec<{ id: number }>('INSERT INTO accounts (code, name, type, parent_id, description) VALUES (?, ?, ?, ?, ?) RETURNING id',
        item.code, item.name, item.type, parentId, item.description).one().id)
    }
  })
  return { created: plan.length }
}

// ---- Journals ----

const JOURNAL_LIST: ListSpec = {
  search: "number || ' ' || reference || ' ' || memo",
  sort: { date: 'date', number: 'number COLLATE NOCASE', total: 'total' },
  defaultSort: '-date',
  facets: { status: { column: 'status', values: { draft: 'draft', posted: 'posted' } } },
}

/** Manual journals, one page: `?q=&status=&sort=&page=&size=&from=&to=` (the opening journal is not listed). */
export function listJournals(sql: SqlStorage, search: string): ListPage<JournalSummary> {
  const params = new URLSearchParams(search)
  const where = ["kind = 'manual'"]
  const values: string[] = []
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  return listPage<JournalSummary>(sql, 'journals', 'id, number, date, reference, memo, status, total, currency_code', JOURNAL_LIST,
    parseListQuery(params, JOURNAL_LIST), { where: where.join(' AND '), params: values })
}

export function getJournal(sql: SqlStorage, id: number): Journal | null {
  const header = sql.exec<Omit<Journal, 'lines'>>(`SELECT j.id, j.number, j.kind, j.date, j.reference, j.memo, j.status, j.total, j.currency_code, j.exchange_rate, j.version,
      j.created_at, c.username AS created_by_name, j.updated_at, u.username AS updated_by_name
    FROM journals j LEFT JOIN users c ON c.id = j.created_by LEFT JOIN users u ON u.id = j.updated_by WHERE j.id = ?`, id).toArray()[0]
  if (!header) return null
  const lines = sql.exec<JournalLine>(`SELECT l.line_no, l.account_id, a.code AS account_code, a.name AS account_name, l.debit, l.credit, l.memo
    FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY l.line_no`, id).toArray()
  return { ...header, lines }
}

const renameEntryField = (error: unknown) => {
  if (error instanceof LedgerError && error.field?.startsWith('entries.')) return new LedgerError(error.message, error.field.replace(/^entries\./, 'lines.'), error.status)
  return error
}

/** Refuses a date before the books start, or on or before the lock date (the new date and the one stored). */
function refuseJournalDates(books: Books, date: string, stored?: string) {
  if (books.lock_date && stored && stored <= books.lock_date) throw new LedgerError(`Jurnal bertanggal ${showDate(stored)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (books.lock_date && date <= books.lock_date) throw new LedgerError(`Tanggal ${showDate(date)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  if (date < books.books_start_date) throw new LedgerError(`Tanggal sebelum tanggal mulai pembukuan (${showDate(books.books_start_date)}).`, 'date')
}

type StoredJournal = { id: number; kind: string; date: string; number: string; version: number }

/**
 * Creates (`id` undefined) or updates a manual journal, as a draft (lines only) or posted (lines and entries).
 * Throws LedgerError; run it inside `posting(...)` so a refusal writes nothing. A draft may be unbalanced; a posted
 * journal needs two lines or more and equal debits and credits. Saving a posted journal as a draft removes its entries.
 */
export function saveJournal(sql: SqlStorage, userId: number, input: JournalInput, id?: number): { journal: Journal } {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = id === undefined ? null : sql.exec<StoredJournal>('SELECT id, kind, date, number, version FROM journals WHERE id = ?', id).toArray()[0]
  if (id !== undefined && (!stored || stored.kind !== 'manual')) throw new LedgerError('Jurnal tidak ditemukan.', undefined, 404)
  if (stored && input.version !== stored.version) throw new LedgerError('Jurnal ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  refuseJournalDates(books, input.date, stored?.date)

  const kept = stored ? new Set(sql.exec<{ account_id: number }>('SELECT account_id FROM journal_lines WHERE journal_id = ?', stored.id).toArray().map((row) => row.account_id)) : new Set<number>()
  input.lines.forEach((line, index) => {
    if (line.debit === 0 && line.credit === 0) throw new LedgerError('Isi debit atau kredit.', `lines.${index}.debit`)
    if (line.debit > 0 && line.credit > 0) throw new LedgerError('Satu baris hanya boleh berisi debit atau kredit.', `lines.${index}.credit`)
    const account = sql.exec<{ type: string }>('SELECT type FROM accounts WHERE id = ?', line.accountId).toArray()[0]
    if (!account) throw new LedgerError('Akun tidak ditemukan.', `lines.${index}.accountId`)
    // Only stock posts to an inventory account; a journal from before keeps the lines it has.
    if (account.type === 'inventory' && !kept.has(line.accountId)) throw new LedgerError('Akun persediaan hanya dipakai oleh stok. Pakai penyesuaian stok atau saldo awal persediaan.', `lines.${index}.accountId`)
    // The aging and the open items are rebuilt from documents only, so receivables and payables move through documents.
    if (account.type === 'accounts-receivable' || account.type === 'accounts-payable') {
      throw new LedgerError(`Akun ${account.type === 'accounts-receivable' ? 'piutang' : 'utang'} tidak bisa dipakai di jurnal umum. Pakai faktur, tagihan, pembayaran, atau nota kredit.`, `lines.${index}.accountId`)
    }
  })
  const debit = input.lines.reduce((sum, line) => sum + line.debit, 0)
  const credit = input.lines.reduce((sum, line) => sum + line.credit, 0)
  if (input.status === 'posted' && input.lines.length < 2) throw new LedgerError('Jurnal minimal dua baris.', 'lines')
  if (input.status === 'posted' && debit !== credit) throw new LedgerError(`Debit dan kredit belum seimbang (selisih ${Math.abs(debit - credit)}). Simpan sebagai draf atau seimbangkan dulu.`, 'lines')
  const number = claimNumber(sql, 'journal', 'journals', input.number, stored || null)
  const journalId = stored
    ? (sql.exec(`UPDATE journals SET number = ?, date = ?, reference = ?, memo = ?, status = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`,
      number, input.date, input.reference, input.memo, input.status, debit, userId, stored.id), stored.id)
    : sql.exec<{ id: number }>(`INSERT INTO journals (number, date, reference, memo, currency_code, exchange_rate, status, total, created_by, updated_by)
        VALUES (?, ?, ?, ?, ?, '1', ?, ?, ?, ?) RETURNING id`, number, input.date, input.reference, input.memo, books.base_currency, input.status, debit, userId, userId).one().id
  sql.exec('DELETE FROM journal_lines WHERE journal_id = ?', journalId)
  input.lines.forEach((line, index) => sql.exec('INSERT INTO journal_lines (journal_id, line_no, account_id, debit, credit, memo) VALUES (?, ?, ?, ?, ?, ?)',
    journalId, index + 1, line.accountId, line.debit, line.credit, line.memo))

  const source = { type: 'journal', id: journalId }
  try {
    if (input.status === 'posted') postEntries(sql, { ...source, date: input.date, currency: books.base_currency, rate: '1' }, input.lines)
    else unpostEntries(sql, source)
  } catch (error) { throw renameEntryField(error) }
  return { journal: getJournal(sql, journalId)! }
}

/** Deletes a manual journal and its entries. Throws LedgerError (404, or locked). */
export function deleteJournal(sql: SqlStorage, id: number): { deleted: true } {
  const books = getBooks(sql)
  const stored = sql.exec<StoredJournal>('SELECT id, kind, date, number, version FROM journals WHERE id = ?', id).toArray()[0]
  if (!books || !stored || stored.kind !== 'manual') throw new LedgerError('Jurnal tidak ditemukan.', undefined, 404)
  if (books.lock_date && stored.date <= books.lock_date) throw new LedgerError(`Jurnal bertanggal ${showDate(stored.date)} sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  unpostEntries(sql, { type: 'journal', id })
  sql.exec('DELETE FROM journal_lines WHERE journal_id = ?', id)
  sql.exec('DELETE FROM journals WHERE id = ?', id)
  return { deleted: true }
}

/** The entries a source posted, with their accounts, in line order. */
export function sourceEntries(sql: SqlStorage, type: string, id: number): SourceEntry[] {
  return sql.exec<SourceEntry>(`SELECT e.line_no, e.date, e.account_id, a.code AS account_code, a.name AS account_name, e.debit, e.credit, e.memo
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE e.source_type = ? AND e.source_id = ? ORDER BY e.line_no`, type, id).toArray()
}

// ---- Opening balances ----

type OpeningRow = { id: number; version: number; updated_at: string; date: string }
const openingJournal = (sql: SqlStorage) => sql.exec<OpeningRow>("SELECT id, version, updated_at, date FROM journals WHERE kind = 'opening'").toArray()[0] ?? null
const equityAccount = (sql: SqlStorage) => sql.exec<{ id: number }>("SELECT id FROM accounts WHERE system_key = 'opening_equity'").toArray()[0]?.id ?? null

/** The amounts entered on the opening balance screen (every line but the balancing one on Ekuitas Saldo Awal). */
export function openingBalances(sql: SqlStorage): OpeningBalances | null {
  const books = getBooks(sql)
  if (!books) return null
  const journal = openingJournal(sql)
  const equity = equityAccount(sql)
  const lines = journal ? sql.exec<{ accountId: number; contactId: number | null; debit: number; credit: number; memo: string }>(
    'SELECT account_id AS accountId, contact_id AS contactId, debit, credit, memo FROM journal_lines WHERE journal_id = ? ORDER BY line_no', journal.id).toArray() : []
  const contacts = journal ? sql.exec<OpeningContact>(
    'SELECT id, display_name, kind FROM contacts WHERE id IN (SELECT contact_id FROM journal_lines WHERE journal_id = ? AND contact_id IS NOT NULL) ORDER BY display_name COLLATE NOCASE', journal.id).toArray() : []
  return {
    date: books.books_start_date, journalId: journal?.id ?? null, version: journal?.version ?? null, updated_at: journal?.updated_at ?? null, equityAccountId: equity,
    lines: lines.filter((line) => !(line.accountId === equity && line.memo === OPENING_DIFFERENCE)).map(({ accountId, contactId, debit, credit }) => ({ accountId, contactId, debit, credit })),
    contacts,
  }
}

const OPENING_DIFFERENCE = 'Selisih saldo awal'

/**
 * A customer's opening balance cannot drop below what payments have been allocated to it (sales: a payment or a credit note
 * can settle the opening balance, F3). `lines` are the new opening lines; a customer left out has 0.
 */
function refuseBelowAllocated(sql: SqlStorage, lines: readonly OpeningLine[]): void {
  // A customer's opening balance is a debit on the receivable, a vendor's a credit on the payable.
  // Only lines on that account count, as in `openingOpen` and the aging.
  const types = new Map(sql.exec<{ id: number; type: string }>('SELECT id, type FROM accounts').toArray().map((row) => [row.id, row.type]))
  const sides: { sql: string; type: string; owed: (line: OpeningLine) => number; field: 'debit' | 'credit'; what: string }[] = [
    { type: 'accounts-receivable', owed: (line) => line.debit - line.credit, field: 'debit', what: 'pembayaran atau nota kreditnya', sql: `SELECT t.contact_id, c.display_name AS name, sum(t.amount) AS amount FROM (
        SELECT p.contact_id, a.amount FROM payment_received_allocations a JOIN payments_received p ON p.id = a.payment_id WHERE a.invoice_id IS NULL
        UNION ALL SELECT n.contact_id, a.amount FROM credit_note_allocations a JOIN credit_notes n ON n.id = a.credit_note_id WHERE a.invoice_id IS NULL
      ) t JOIN contacts c ON c.id = t.contact_id GROUP BY t.contact_id` },
    { type: 'accounts-payable', owed: (line) => line.credit - line.debit, field: 'credit', what: 'pembayaran atau nota kredit pemasoknya', sql: `SELECT t.contact_id, c.display_name AS name, sum(t.amount) AS amount FROM (
        SELECT p.contact_id, a.amount FROM payment_made_allocations a JOIN payments_made p ON p.id = a.payment_id WHERE a.bill_id IS NULL
        UNION ALL SELECT n.contact_id, a.amount FROM vendor_credit_allocations a JOIN vendor_credits n ON n.id = a.vendor_credit_id WHERE a.bill_id IS NULL
      ) t JOIN contacts c ON c.id = t.contact_id GROUP BY t.contact_id` },
  ]
  for (const side of sides) {
    for (const row of sql.exec<{ contact_id: number; name: string; amount: number }>(side.sql).toArray()) {
      const own = (line: OpeningLine) => line.contactId === row.contact_id && types.get(line.accountId) === side.type
      const opening = lines.reduce((sum, line) => (own(line) ? sum + side.owed(line) : sum), 0)
      if (opening >= row.amount) continue
      const index = lines.findIndex(own)
      throw new LedgerError(`Saldo awal ${row.name} tidak boleh kurang dari yang sudah dibayar (${row.amount}). Hapus atau ubah ${side.what} dulu.`, index >= 0 ? `lines.${index}.${side.field}` : 'lines')
    }
  }
}

/**
 * Saves the opening balances as the one opening journal, dated on the books start date and posted (source
 * `opening`). The difference between debits and credits goes to Ekuitas Saldo Awal. No lines removes the journal.
 * Throws LedgerError; run it inside `posting(...)`.
 */
export function saveOpeningBalances(sql: SqlStorage, userId: number, input: OpeningInput): OpeningBalances {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  const stored = openingJournal(sql)
  if (stored && input.version !== stored.version) throw new LedgerError('Saldo awal baru saja diubah orang lain. Muat ulang lalu coba lagi.', undefined, 409)
  if (books.lock_date && books.books_start_date <= books.lock_date) throw new LedgerError(`Tanggal mulai pembukuan sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  const equity = equityAccount(sql)
  if (!equity) throw new LedgerError('Akun Ekuitas Saldo Awal tidak ditemukan.')

  const seen = new Set<string>()
  input.lines.forEach((line, index) => {
    if (line.debit > 0 && line.credit > 0) throw new LedgerError('Isi debit atau kredit, tidak keduanya.', `lines.${index}.credit`)
    if (line.accountId === equity) throw new LedgerError('Ekuitas Saldo Awal terisi otomatis dari selisih.', `lines.${index}.accountId`)
    const key = `${line.accountId}:${line.contactId ?? ''}`
    if (seen.has(key)) throw new LedgerError(line.contactId === null ? 'Akun ini muncul dua kali.' : 'Kontak ini muncul dua kali di akun yang sama.', `lines.${index}.${line.contactId === null ? 'accountId' : 'contactId'}`)
    seen.add(key)
  })

  refuseBelowAllocated(sql, input.lines)
  // An inventory account has no plain row (the stock engine posts it); a line from before keeps working until it is removed.
  const had = new Set(stored ? sql.exec<{ account_id: number }>('SELECT account_id FROM journal_lines WHERE journal_id = ?', stored.id).toArray().map((row) => row.account_id) : [])
  input.lines.forEach((line, index) => {
    if (!had.has(line.accountId) && sql.exec("SELECT 1 FROM accounts WHERE id = ? AND type = 'inventory'", line.accountId).toArray().length) {
      throw new LedgerError('Akun persediaan terisi dari stok awal tiap barang, bukan dari baris saldo.', `lines.${index}.accountId`)
    }
  })

  writeOpening(sql, userId, books, equity, input.lines)
  return openingBalances(sql)!
}

/**
 * The opening stock the inventory plugin saved (`stock_movements` of source `opening`): one entry per item, the stock's
 * value on the item's inventory account. They are read here by SQL, as ACCOUNT_REFERENCES reads other plugins' tables.
 */
function openingStockEntries(sql: SqlStorage): PostEntry[] {
  return sql.exec<{ accountId: number; itemId: number; quantity: number; debit: number }>(`SELECT i.inventory_account_id AS accountId, m.item_id AS itemId, m.quantity, m.total_cost AS debit
    FROM stock_movements m JOIN items i ON i.id = m.item_id WHERE m.source_type = 'opening' ORDER BY m.item_id`).toArray()
    .map((row) => ({ ...row, credit: 0, memo: OPENING_STOCK }))
}
const OPENING_STOCK = 'Persediaan awal'

/**
 * Writes the opening journal from its plain lines (the screen's) and the opening stock: the journal rows hold the plain
 * lines and the balancing one, the entries those plus one per item of stock. Neither plain lines nor stock removes the
 * journal. Throws LedgerError; run inside `posting(...)`.
 */
function writeOpening(sql: SqlStorage, userId: number, books: Books, equity: number, plain: readonly OpeningLine[]): void {
  const stored = openingJournal(sql)
  const stock = openingStockEntries(sql)
  const source = { type: 'opening', id: stored?.id ?? 0 }
  if (plain.length === 0 && stock.length === 0) {
    if (stored) {
      unpostEntries(sql, source)
      sql.exec('DELETE FROM journal_lines WHERE journal_id = ?', stored.id)
      sql.exec('DELETE FROM journals WHERE id = ?', stored.id)
    }
    return
  }

  const difference = plain.reduce((sum, line) => sum + line.debit - line.credit, 0) + stock.reduce((sum, entry) => sum + entry.debit - entry.credit, 0)
  const balancing = difference === 0 ? [] : [{ accountId: equity, debit: difference < 0 ? -difference : 0, credit: difference > 0 ? difference : 0, memo: OPENING_DIFFERENCE }]
  const own = plain.map((line) => ({ ...line, memo: '' }))
  const lines = [...own, ...balancing]
  const total = lines.reduce((sum, line) => sum + line.debit, 0) + stock.reduce((sum, entry) => sum + entry.debit, 0)
  let id = stored?.id
  if (stored) {
    sql.exec(`UPDATE journals SET date = ?, total = ?, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), version = version + 1 WHERE id = ?`, books.books_start_date, total, userId, stored.id)
  } else {
    let number = 'SALDO-AWAL'
    for (let n = 2; sql.exec('SELECT 1 FROM journals WHERE number = ?', number).toArray().length; n++) number = `SALDO-AWAL-${n}`
    id = sql.exec<{ id: number }>(`INSERT INTO journals (number, kind, date, memo, currency_code, exchange_rate, status, total, created_by, updated_by)
      VALUES (?, 'opening', ?, 'Saldo awal', ?, '1', 'posted', ?, ?, ?) RETURNING id`, number, books.books_start_date, books.base_currency, total, userId, userId).one().id
  }
  sql.exec('DELETE FROM journal_lines WHERE journal_id = ?', id!)
  lines.forEach((line, index) => sql.exec('INSERT INTO journal_lines (journal_id, line_no, account_id, contact_id, debit, credit, memo) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id!, index + 1, line.accountId, 'contactId' in line ? line.contactId : null, line.debit, line.credit, line.memo))
  try {
    postEntries(sql, { type: 'opening', id: id!, date: books.books_start_date, currency: books.base_currency, rate: '1' }, [...own, ...stock, ...balancing])
  } catch (error) { throw renameEntryField(error) }
}

/**
 * Posts the opening journal again after the inventory plugin changed the opening stock: the plain lines stay as saved,
 * the stock entries are read from `stock_movements`. Throws LedgerError (a locked start date, an inactive account).
 */
export function repostOpening(sql: SqlStorage, userId: number): void {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  if (books.lock_date && books.books_start_date <= books.lock_date) throw new LedgerError(`Tanggal mulai pembukuan sudah dikunci (tanggal kunci ${showDate(books.lock_date)}).`, 'date')
  const equity = equityAccount(sql)
  if (!equity) throw new LedgerError('Akun Ekuitas Saldo Awal tidak ditemukan.')
  writeOpening(sql, userId, books, equity, openingBalances(sql)!.lines)
}

/** The version of the opening journal, null when there is none: the opening screen and the opening stock save under it. */
export const openingVersion = (sql: SqlStorage): number | null => openingJournal(sql)?.version ?? null

// ---- Lock date ----

export function lockState(sql: SqlStorage): LockState | null {
  const books = getBooks(sql)
  if (!books) return null
  const history = sql.exec<LockState['history'][number]>(`SELECT l.id, l.old_date, l.new_date, l.changed_at, u.username AS changed_by_name, l.reason
    FROM lock_changes l LEFT JOIN users u ON u.id = l.changed_by ORDER BY l.id DESC LIMIT 100`).toArray()
  return { lock_date: books.lock_date, books_start_date: books.books_start_date, history }
}

/**
 * Changes the lock date (admin only, by its route). Nothing dated on or before it can be created, changed, or
 * deleted. Moving it earlier or removing it needs a reason. A date after `today` (the books' time zone) is refused.
 */
export function setLockDate(sql: SqlStorage, userId: number, input: LockInput, today: string): LockState | Refusal {
  const books = getBooks(sql)
  if (!books) return NOT_SET_UP
  if (input.date === books.lock_date) return { error: 'Tanggal kunci tidak berubah.', field: 'date', status: 400 }
  if (input.date && input.date > today) return { error: 'Tanggal kunci tidak boleh setelah hari ini.', field: 'date', status: 400 }
  const earlier = books.lock_date !== null && (input.date === null || input.date < books.lock_date)
  if (earlier && !input.reason) return { error: 'Tulis alasan membuka periode yang sudah dikunci.', field: 'reason', status: 400 }
  sql.exec(`UPDATE ledger_books SET lock_date = ?, lock_changed_by = ?, lock_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 1`, input.date, userId)
  sql.exec('INSERT INTO lock_changes (old_date, new_date, changed_by, reason) VALUES (?, ?, ?, ?)', books.lock_date, input.date, userId, input.reason)
  return lockState(sql)!
}

// ---- Reports ----

/** The document number of an entry's source, for sources whose number lives in `journals`. Other plugins add theirs. */
export const SOURCE_NUMBER = `CASE e.source_type
  WHEN 'journal' THEN (SELECT j.number FROM journals j WHERE j.id = e.source_id)
  WHEN 'opening' THEN (SELECT j.number FROM journals j WHERE j.id = e.source_id)
  WHEN 'invoice' THEN (SELECT v.number FROM invoices v WHERE v.id = e.source_id)
  WHEN 'sales_receipt' THEN (SELECT r.number FROM sales_receipts r WHERE r.id = e.source_id)
  WHEN 'credit_note' THEN (SELECT n.number FROM credit_notes n WHERE n.id = e.source_id)
  WHEN 'credit_note_refund' THEN (SELECT n.number FROM credit_note_refunds r JOIN credit_notes n ON n.id = r.credit_note_id WHERE r.id = e.source_id)
  WHEN 'invoice_write_off' THEN (SELECT v.number FROM invoice_write_offs w JOIN invoices v ON v.id = w.invoice_id WHERE w.id = e.source_id)
  WHEN 'payment_received' THEN (SELECT r.number FROM payments_received r WHERE r.id = e.source_id)
  WHEN 'bill' THEN (SELECT b.number FROM bills b WHERE b.id = e.source_id)
  WHEN 'payment_made' THEN (SELECT r.number FROM payments_made r WHERE r.id = e.source_id)
  WHEN 'expense' THEN (SELECT x.number FROM expenses x WHERE x.id = e.source_id)
  WHEN 'vendor_credit' THEN (SELECT n.number FROM vendor_credits n WHERE n.id = e.source_id)
  WHEN 'vendor_credit_refund' THEN (SELECT n.number FROM vendor_credit_refunds r JOIN vendor_credits n ON n.id = r.vendor_credit_id WHERE r.id = e.source_id)
  WHEN 'bank_transaction' THEN (SELECT t.number FROM bank_transactions t WHERE t.id = e.source_id)
  WHEN 'inventory_return_difference' THEN (SELECT n.number FROM vendor_credits n WHERE n.id = e.source_id)
  WHEN 'cogs_invoice' THEN (SELECT v.number FROM invoices v WHERE v.id = e.source_id)
  WHEN 'cogs_receipt' THEN (SELECT r.number FROM sales_receipts r WHERE r.id = e.source_id)
  WHEN 'cogs_credit_note' THEN (SELECT n.number FROM credit_notes n WHERE n.id = e.source_id)
  WHEN 'adjustment' THEN (SELECT a.number FROM inventory_adjustments a WHERE a.id = e.source_id)
END`

/** The SQL that narrows `ledger_entries e` (and the accounts) to a filter, and its parameters in order. */
function ledgerFilterSql(filter: LedgerFilter): { entries: string; accounts: string; params: (string | number)[]; accountParams: number[] } {
  const params: (string | number)[] = []
  let entries = ''
  if (filter.sources) {
    entries += ` AND e.source_type IN (${filter.sources.map(() => '?').join(', ')})`
    params.push(...filter.sources)
  }
  if (filter.contactId !== null) {
    // One EXISTS per table: this SQLite refuses long compound SELECTs.
    const owns = (type: string, table: string) => `(e.source_type = '${type}' AND EXISTS (SELECT 1 FROM ${table} d WHERE d.id = e.source_id AND d.contact_id = ?))`
    entries += ` AND (e.contact_id = ? OR EXISTS (SELECT 1 FROM ledger_entries x WHERE x.source_type = e.source_type AND x.source_id = e.source_id AND x.contact_id = ?)
      OR ${owns('sales_receipt', 'sales_receipts')} OR ${owns('expense', 'expenses')} OR ${owns('bank_transaction', 'bank_transactions')})`
    params.push(filter.contactId, filter.contactId, filter.contactId, filter.contactId, filter.contactId)
  }
  const ids = filter.accountIds
  return { entries, accounts: ids ? ` WHERE a.id IN (${ids.map(() => '?').join(', ')})` : '', params, accountParams: ids ?? [] }
}

/**
 * Every account with its balance before `from`, its debits and credits from `from` to `to`, and its balance at `to`.
 * Accounts with nothing at all are left out unless `zero`. A `filter` counts only the entries it lets through.
 */
export function trialBalance(sql: SqlStorage, period: ReportPeriod, zero = false, filter: LedgerFilter = NO_LEDGER_FILTER): TrialBalance {
  const narrow = ledgerFilterSql(filter)
  const rows = sql.exec<Omit<TrialBalance['rows'][number], 'active'> & { active: number }>(`SELECT a.id AS account_id, a.code, a.name, a.type, a.parent_id, a.active,
      coalesce(sum(CASE WHEN e.date < ? THEN e.debit - e.credit END), 0) AS opening,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.debit END), 0) AS debit,
      coalesce(sum(CASE WHEN e.date >= ? THEN e.credit END), 0) AS credit,
      coalesce(sum(e.debit - e.credit), 0) AS closing
    FROM accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id AND e.date <= ?${narrow.entries}${narrow.accounts}
    GROUP BY a.id ORDER BY a.code COLLATE NOCASE`, period.from, period.from, period.from, period.to, ...narrow.params, ...narrow.accountParams).toArray()
    .map((row) => ({ ...row, active: row.active === 1 }))
  return { ...period, rows: zero ? rows : rows.filter((row) => row.opening !== 0 || row.debit !== 0 || row.credit !== 0 || row.closing !== 0) }
}

/** Per account (or the chosen ones): the balance before `from`, every entry to `to` with running balances, the closing balance. All of it follows `filter`. */
export function generalLedger(sql: SqlStorage, period: ReportPeriod, filter: LedgerFilter = NO_LEDGER_FILTER): GeneralLedger {
  const balances = trialBalance(sql, period, false, filter).rows
  // An account that was asked for is listed even when it has nothing.
  for (const id of filter.accountIds ?? []) {
    const wanted = balances.some((row) => row.account_id === id) ? null : getAccount(sql, id)
    if (wanted) balances.push({ account_id: wanted.id, code: wanted.code, name: wanted.name, type: wanted.type, parent_id: wanted.parent_id, active: wanted.active, opening: 0, debit: 0, credit: 0, closing: 0 })
  }
  balances.sort((a, b) => a.code.localeCompare(b.code, undefined, { sensitivity: 'base' }))
  const narrow = ledgerFilterSql(filter)
  const lines = sql.exec<GeneralLedger['accounts'][number]['lines'][number] & { account_id: number }>(`SELECT e.id, e.account_id, e.date, e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, e.memo, e.debit, e.credit, 0 AS balance
    FROM ledger_entries e WHERE e.date BETWEEN ? AND ?${narrow.entries}${filter.accountIds ? ` AND e.account_id IN (${filter.accountIds.map(() => '?').join(', ')})` : ''} ORDER BY e.account_id, e.date, e.id`,
  period.from, period.to, ...narrow.params, ...narrow.accountParams).toArray()
  const byAccount = new Map<number, typeof lines>()
  for (const line of lines) byAccount.set(line.account_id, [...(byAccount.get(line.account_id) ?? []), line])
  return {
    ...period,
    accounts: balances.map((row) => {
      let running = row.opening
      return {
        account_id: row.account_id, code: row.code, name: row.name, type: row.type, opening: row.opening, debit: row.debit, credit: row.credit, closing: row.closing,
        lines: (byAccount.get(row.account_id) ?? []).map(({ account_id: _, ...line }) => ({ ...line, balance: (running += line.debit - line.credit) })),
      }
    }),
  }
}

/** Every source with entries in the period, by date, with its entries and their accounts. */
export function journalReport(sql: SqlStorage, period: ReportPeriod): JournalReport {
  const entries = sql.exec<{ source_type: string; source_id: number; date: string; number: string | null; account_id: number; code: string; name: string; debit: number; credit: number; memo: string }>(
    `SELECT e.source_type, e.source_id, e.date, ${SOURCE_NUMBER} AS number, e.account_id, a.code, a.name, e.debit, e.credit, e.memo
    FROM ledger_entries e JOIN accounts a ON a.id = e.account_id WHERE e.date BETWEEN ? AND ? ORDER BY e.date, e.source_type, e.source_id, e.line_no`, period.from, period.to).toArray()
  const sources: JournalReport['sources'] = []
  for (const entry of entries) {
    let source = sources.at(-1)
    if (!source || source.source_type !== entry.source_type || source.source_id !== entry.source_id) {
      const memo = entry.source_type === 'journal' || entry.source_type === 'opening'
        ? sql.exec<{ memo: string }>('SELECT memo FROM journals WHERE id = ?', entry.source_id).toArray()[0]?.memo ?? '' : ''
      source = { source_type: entry.source_type, source_id: entry.source_id, date: entry.date, number: entry.number, memo, lines: [] }
      sources.push(source)
    }
    source.lines.push({ account_id: entry.account_id, code: entry.code, name: entry.name, debit: entry.debit, credit: entry.credit, memo: entry.memo })
  }
  return { ...period, sources }
}

// ---- Books settings ----

/**
 * Changes the books' facts (admin only, by its route). The base currency and the start date change only while
 * nothing is recorded (AC-F0-06); the fiscal start month and the time zone at any time.
 */
export function updateBooks(sql: SqlStorage, input: BooksUpdate): BooksState | Refusal {
  const books = getBooks(sql)
  if (!books) return NOT_SET_UP
  const inUse = booksInUse(sql)
  if (input.baseCurrency !== books.base_currency) {
    if (inUse) return { error: 'Mata uang dasar tidak bisa diganti karena sudah ada transaksi.', field: 'baseCurrency', status: 409 }
    if (!sql.exec('SELECT 1 FROM currencies WHERE code = ?', input.baseCurrency).toArray().length) return { error: 'Mata uang tidak dikenal.', field: 'baseCurrency', status: 400 }
  }
  if (input.booksStartDate !== books.books_start_date && inUse) return { error: 'Tanggal mulai pembukuan tidak bisa diganti karena sudah ada transaksi.', field: 'booksStartDate', status: 409 }
  sql.exec('UPDATE ledger_books SET base_currency = ?, books_start_date = ?, fiscal_start_month = ?, timezone = ? WHERE id = 1',
    input.baseCurrency, input.booksStartDate, input.fiscalStartMonth, input.timezone)
  sql.exec('UPDATE currencies SET active = 1 WHERE code = ?', input.baseCurrency)
  return booksState(sql)
}

// ---- Command palette ----

/** Accounts by code or name and journals by number or reference, a few of each. */
export function searchLedger(sql: SqlStorage, query: string): SearchHit[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const accounts = sql.exec<{ id: number; code: string; name: string; type: string }>(
    "SELECT id, code, name, type FROM accounts WHERE code LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' ORDER BY active DESC, code COLLATE NOCASE LIMIT 6", like, like).toArray()
  const journals = sql.exec<{ id: number; number: string; date: string; reference: string; memo: string }>(
    "SELECT id, number, date, reference, memo FROM journals WHERE kind = 'manual' AND (number LIKE ? ESCAPE '\\' OR reference LIKE ? ESCAPE '\\') ORDER BY date DESC, id DESC LIMIT 6", like, like).toArray()
  return [
    ...accounts.map((a) => ({ kind: 'account' as const, id: a.id, label: `${a.code} ${a.name}`, description: accountType(a.type)?.label ?? a.type })),
    ...journals.map((j) => ({ kind: 'journal' as const, id: j.id, label: j.number, description: [showDate(j.date), j.reference || j.memo].filter(Boolean).join(' · ') })),
  ]
}
