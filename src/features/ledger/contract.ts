// Shared by client and server: no React, Hono, or database imports.
import { accountType } from './account-types'
import { TEMPLATES, type TemplateKey } from './templates'

export type Currency = { code: string; name: string; symbol: string; precision: number; active: boolean }

/** The books' fixed facts, or null before the setup wizard ran. */
export type Books = {
  base_currency: string
  books_start_date: string
  fiscal_start_month: number
  timezone: string
  lock_date: string | null
  setup_at: string
}

/** `inUse`: the books have journals or entries, so the base currency and the start date can no longer change. */
export type BooksState = { books: Books | null; currencies: Currency[]; today: string; inUse: boolean }

export type SetupInput = {
  baseCurrency: string
  booksStartDate: string
  fiscalStartMonth: number
  timezone: string
  template: TemplateKey
}

/** Time zones offered in Indonesia first (WIB, WITA, WIT), then a few neighbours. */
export const TIMEZONES = [
  { id: 'Asia/Jakarta', label: 'WIB (Jakarta)' },
  { id: 'Asia/Makassar', label: 'WITA (Makassar)' },
  { id: 'Asia/Jayapura', label: 'WIT (Jayapura)' },
  { id: 'Asia/Singapore', label: 'Singapura' },
  { id: 'Asia/Kuala_Lumpur', label: 'Kuala Lumpur' },
  { id: 'UTC', label: 'UTC' },
] as const

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'] as const

/** Whether text is a real calendar date `YYYY-MM-DD` (no 31 February). */
export function isDate(text: unknown): text is string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 1900 && year <= 2999
}

export type FieldError = { error: string; field?: string }

/** Validates the setup wizard's answers. Currency existence is checked on the server. */
export function parseSetup(value: unknown): SetupInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { baseCurrency, booksStartDate, fiscalStartMonth, timezone, template } = value as Record<string, unknown>
  if (typeof baseCurrency !== 'string' || !/^[A-Z]{3}$/.test(baseCurrency)) return { error: 'Pilih mata uang dasar.', field: 'baseCurrency' }
  if (!isDate(booksStartDate)) return { error: 'Tanggal mulai pembukuan tidak valid.', field: 'booksStartDate' }
  if (typeof fiscalStartMonth !== 'number' || !Number.isInteger(fiscalStartMonth) || fiscalStartMonth < 1 || fiscalStartMonth > 12) return { error: 'Pilih bulan awal tahun buku.', field: 'fiscalStartMonth' }
  if (typeof timezone !== 'string' || !TIMEZONES.some((zone) => zone.id === timezone)) return { error: 'Pilih zona waktu.', field: 'timezone' }
  if (typeof template !== 'string' || !(template in TEMPLATES)) return { error: 'Pilih daftar akun awal.', field: 'template' }
  return { baseCurrency, booksStartDate, fiscalStartMonth, timezone, template: template as TemplateKey }
}

/** Answer of every accounting API before the wizard ran. */
export const NOT_SET_UP = { error: 'Pembukuan belum disiapkan. Admin perlu menyelesaikan penyiapan terlebih dahulu.', status: 409 } as const

/** A refusal from the server: the message, the field it is about, the HTTP status, and whether confirming would let it through. */
export type Refusal = FieldError & { status: number; confirm?: boolean }

/** One account of the chart, with its balance in the base currency (debits minus credits, every entry). */
export type Account = {
  id: number
  code: string
  name: string
  type: string
  parent_id: number | null
  description: string
  active: boolean
  system_key: string | null
  currency_code: string | null
  version: number
  /** Debits minus credits over all entries, base currency. */
  balance: number
  entries: number
  children: number
}

export type AccountInput = { code: string; name: string; type: string; parentId: number | null; description: string }
export type AccountUpdate = AccountInput & { version: number }

/** One entry of an account, with the running balance (debits minus credits) after it. */
export type AccountEntry = {
  id: number
  date: string
  source_type: string
  source_id: number
  line_no: number
  memo: string
  debit: number
  credit: number
  balance: number
}
/** An account's entries in a period: the balance before it, one page of entries, and the balance at its end. */
export type AccountEntries = { opening: number; closing: number; items: AccountEntry[]; total: number; page: number; size: number }

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Validates an account form. Uniqueness, the parent, and the rules on entries are checked on the server. */
export function parseAccount(value: unknown): AccountInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { code, name, type, parentId = null, description = '' } = value as Record<string, unknown>
  if (typeof code !== 'string' || !/^[\w.\-/]{1,20}$/.test(code.trim())) return { error: 'Kode akun 1–20 karakter: huruf, angka, titik, strip, garis miring.', field: 'code' }
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 120) return { error: 'Nama akun wajib, maks. 120 karakter.', field: 'name' }
  if (typeof type !== 'string' || !accountType(type)) return { error: 'Pilih tipe akun.', field: 'type' }
  if (parentId !== null && !positiveId(parentId)) return { error: 'Akun induk tidak valid.', field: 'parentId' }
  if (typeof description !== 'string' || description.length > 500) return { error: 'Keterangan maks. 500 karakter.', field: 'description' }
  return { code: code.trim(), name: name.trim(), type, parentId: parentId as number | null, description: description.trim() }
}

export function parseAccountUpdate(value: unknown): AccountUpdate | FieldError {
  const input = parseAccount(value)
  if ('error' in input) return input
  const { version } = value as Record<string, unknown>
  if (!positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  return { ...input, version: version as number }
}

/** `?from=&to=&page=` of an account's entries; dates are optional, page starts at 1. */
export function parseEntriesQuery(search: URLSearchParams): { from: string | null; to: string | null; page: number; size: number } | FieldError {
  const from = search.get('from') || null
  const to = search.get('to') || null
  if (from !== null && !isDate(from)) return { error: 'Tanggal awal tidak valid.', field: 'from' }
  if (to !== null && !isDate(to)) return { error: 'Tanggal akhir tidak valid.', field: 'to' }
  if (from && to && from > to) return { error: 'Tanggal awal setelah tanggal akhir.', field: 'from' }
  const page = Number(search.get('page') ?? '1')
  const size = Number(search.get('size') ?? '50')
  if (!Number.isSafeInteger(page) || page < 1) return { error: 'Halaman tidak valid.', field: 'page' }
  if (!Number.isSafeInteger(size) || size < 1 || size > 200) return { error: 'Ukuran halaman 1–200.', field: 'size' }
  return { from, to, page, size }
}

/** A problem in a pasted row (its index in the records sent), on one field or the whole row. */
export type ImportIssue = { row: number; field?: string; message: string }
/** One pasted account: every cell as text. */
export type AccountImportRecord = { code: string; name: string; type: string; parent: string; description: string }

/** The template's Beban Administrasi Bank: the account a payment's bank fee goes to until the user picks another. */
export const BANK_FEE_CODE = '6-10700'

/** Validates a payment's optional bank fee: an amount (0 for none) and, when there is one, its account. Pure, shared by both payment forms' parsers. */
export function parseBankFee(fee: unknown, feeAccountId: unknown): { fee: number; feeAccountId: number | null } | { error: string; field: string } {
  const amount = fee ?? 0
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) return { error: 'Biaya bank tidak valid.', field: 'fee' }
  if (amount === 0) return { fee: 0, feeAccountId: null }
  if (typeof feeAccountId !== 'number' || !Number.isSafeInteger(feeAccountId) || feeAccountId < 1) return { error: 'Pilih akun biaya bank.', field: 'feeAccountId' }
  return { fee: amount, feeAccountId }
}

export const IMPORT_MAX_ROWS = 1000

/** `{ records: [...] }` of an accounts import: at most 1000 rows of text cells. */
export function parseAccountImport(value: unknown): AccountImportRecord[] | FieldError {
  const records = value && typeof value === 'object' ? (value as { records?: unknown }).records : undefined
  if (!Array.isArray(records) || records.length === 0) return { error: 'Tidak ada baris untuk diimpor.' }
  if (records.length > IMPORT_MAX_ROWS) return { error: `Paling banyak ${IMPORT_MAX_ROWS} baris sekali impor.` }
  const text = (cell: unknown) => typeof cell === 'string' ? cell : cell === undefined || cell === null ? '' : String(cell)
  const rows: AccountImportRecord[] = []
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return { error: 'Data tidak valid.' }
    const { code, name, type, parent, description } = record as Record<string, unknown>
    rows.push({ code: text(code), name: text(name), type: text(type), parent: text(parent), description: text(description) })
  }
  return rows
}

// ---- Journals ----

export type JournalStatus = 'draft' | 'posted'
export type JournalLineInput = { accountId: number; debit: number; credit: number; memo: string }
/** A journal form. `number` '' takes the next number of the sequence. `version` is required on update. */
export type JournalInput = { number: string; date: string; reference: string; memo: string; status: JournalStatus; lines: JournalLineInput[]; version?: number }

export type JournalSummary = { id: number; number: string; date: string; reference: string; memo: string; status: JournalStatus; total: number; currency_code: string }
export type JournalLine = { line_no: number; account_id: number; account_code: string; account_name: string; debit: number; credit: number; memo: string }
export type Journal = JournalSummary & {
  kind: 'manual' | 'opening'
  exchange_rate: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: JournalLine[]
}

/** One posted entry of a source, for the "Jurnal" tab of every drawer. Amounts in the base currency. */
export type SourceEntry = { line_no: number; date: string; account_id: number; account_code: string; account_name: string; debit: number; credit: number; memo: string }

export const JOURNAL_MAX_LINES = 500
const amount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** Validates a journal form's shape. Balance, accounts, dates, and the lock are checked on the server. */
export function parseJournal(value: unknown): JournalInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { number = '', date, reference = '', memo = '', status, lines, version } = value as Record<string, unknown>
  if (typeof number !== 'string' || number.trim().length > 30 || /[\u0000-\u001f]/.test(number)) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof reference !== 'string' || reference.length > 100) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  if (typeof memo !== 'string' || memo.length > 1000) return { error: 'Keterangan maks. 1.000 karakter.', field: 'memo' }
  if (status !== 'draft' && status !== 'posted') return { error: 'Status tidak valid.', field: 'status' }
  if (version !== undefined && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  if (!Array.isArray(lines) || lines.length === 0) return { error: 'Isi minimal satu baris.', field: 'lines' }
  if (lines.length > JOURNAL_MAX_LINES) return { error: `Maks. ${JOURNAL_MAX_LINES} baris.`, field: 'lines' }
  const parsed: JournalLineInput[] = []
  for (const [index, line] of lines.entries()) {
    if (!line || typeof line !== 'object') return { error: 'Baris tidak valid.', field: `lines.${index}` }
    const { accountId, debit = 0, credit = 0, memo: lineMemo = '' } = line as Record<string, unknown>
    if (!positiveId(accountId)) return { error: 'Pilih akun.', field: `lines.${index}.accountId` }
    if (!amount(debit)) return { error: 'Debit tidak valid.', field: `lines.${index}.debit` }
    if (!amount(credit)) return { error: 'Kredit tidak valid.', field: `lines.${index}.credit` }
    if (typeof lineMemo !== 'string' || lineMemo.length > 500) return { error: 'Keterangan baris maks. 500 karakter.', field: `lines.${index}.memo` }
    parsed.push({ accountId: accountId as number, debit: debit as number, credit: credit as number, memo: lineMemo.trim() })
  }
  return { number: number.trim(), date, reference: reference.trim(), memo: memo.trim(), status, lines: parsed, ...(version === undefined ? {} : { version: version as number }) }
}

// ---- Opening balances ----

/** `contactId` names the customer or vendor of a receivable or payable line (null on every other line). */
export type OpeningLine = { accountId: number; contactId: number | null; debit: number; credit: number }
/** A contact an opening balance line mentions, for showing its name. */
export type OpeningContact = { id: number; display_name: string; kind: 'customer' | 'vendor' }
/** The opening balance screen: every amount entered (not the balancing line), the date, and the journal's version. */
export type OpeningBalances = { date: string; journalId: number | null; version: number | null; updated_at: string | null; equityAccountId: number | null; lines: OpeningLine[]; contacts: OpeningContact[] }
export type OpeningInput = { version: number | null; lines: OpeningLine[] }

/** `{ version, lines }` of the opening balance screen (lines of zero are dropped). */
export function parseOpening(value: unknown): OpeningInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { version = null, lines } = value as Record<string, unknown>
  if (version !== null && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  if (!Array.isArray(lines) || lines.length > 5000) return { error: 'Baris tidak valid.', field: 'lines' }
  const parsed: OpeningLine[] = []
  for (const [index, line] of lines.entries()) {
    const { accountId, contactId = null, debit = 0, credit = 0 } = (line ?? {}) as Record<string, unknown>
    if (!positiveId(accountId)) return { error: 'Akun tidak valid.', field: `lines.${index}.accountId` }
    if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: `lines.${index}.contactId` }
    if (!amount(debit) || !amount(credit)) return { error: 'Nominal tidak valid.', field: `lines.${index}.debit` }
    if ((debit as number) > 0 || (credit as number) > 0) parsed.push({ accountId: accountId as number, contactId: contactId as number | null, debit: debit as number, credit: credit as number })
  }
  return { version: version as number | null, lines: parsed }
}

// ---- Lock date ----

export type LockChange = { id: number; old_date: string | null; new_date: string | null; changed_at: string; changed_by_name: string | null; reason: string }
export type LockState = { lock_date: string | null; books_start_date: string; history: LockChange[] }
/** A new lock date (null opens every period) and, when it moves earlier, why. */
export type LockInput = { date: string | null; reason: string }

export function parseLock(value: unknown): LockInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { date = null, reason = '' } = value as Record<string, unknown>
  if (date !== null && !isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (typeof reason !== 'string' || reason.trim().length > 500) return { error: 'Alasan maks. 500 karakter.', field: 'reason' }
  return { date: date as string | null, reason: reason.trim() }
}

const SHORT_DATE = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** `2026-11-05` → `5 Nov 2026`, for messages. */
export const showDate = (date: string) => SHORT_DATE.format(new Date(`${date}T00:00:00Z`))

// ---- Reports ----

export type ReportPeriod = { from: string; to: string }
/** One account of the trial balance: balance before the period, movements in it, balance at its end (debits minus credits). */
export type TrialBalanceRow = { account_id: number; code: string; name: string; type: string; parent_id: number | null; active: boolean; opening: number; debit: number; credit: number; closing: number }
export type TrialBalance = ReportPeriod & { rows: TrialBalanceRow[] }

export type LedgerLine = { id: number; date: string; source_type: string; source_id: number; number: string | null; memo: string; debit: number; credit: number; balance: number }
export type LedgerAccount = { account_id: number; code: string; name: string; type: string; opening: number; debit: number; credit: number; closing: number; lines: LedgerLine[] }
export type GeneralLedger = ReportPeriod & { accounts: LedgerAccount[] }

export type JournalReportSource = { source_type: string; source_id: number; date: string; number: string | null; memo: string; lines: { account_id: number; code: string; name: string; debit: number; credit: number; memo: string }[] }
export type JournalReport = ReportPeriod & { sources: JournalReportSource[] }

/**
 * What narrows the general ledger (and the trial balance behind it): accounts, one contact, source types. `null`: no
 * limit. A contact's entries are those that name it and every entry of a source that has a line naming it (an invoice
 * for the customer, with its income and tax lines), or whose document belongs to it (a cash sale, an expense).
 */
export type LedgerFilter = { accountIds: number[] | null; contactId: number | null; sources: string[] | null }
export const NO_LEDGER_FILTER: LedgerFilter = { accountIds: null, contactId: null, sources: null }

/** `?account=1,2&contact=5&source=invoice,bill` of the general ledger (every part optional). */
export function parseLedgerFilter(search: URLSearchParams): LedgerFilter | FieldError {
  const list = (name: string) => (search.get(name) ?? '').split(',').map((part) => part.trim()).filter(Boolean)
  const accounts = list('account')
  if (accounts.length > 50) return { error: 'Maks. 50 akun.', field: 'account' }
  if (accounts.some((id) => !/^[1-9]\d{0,15}$/.test(id))) return { error: 'Akun tidak valid.', field: 'account' }
  const contact = search.get('contact')
  if (contact !== null && !/^[1-9]\d{0,15}$/.test(contact)) return { error: 'Kontak tidak valid.', field: 'contact' }
  const sources = list('source')
  if (sources.length > 30 || sources.some((type) => !/^[a-z_]{1,40}$/.test(type))) return { error: 'Jenis sumber tidak valid.', field: 'source' }
  return { accountIds: accounts.length ? [...new Set(accounts.map(Number))] : null, contactId: contact === null ? null : Number(contact), sources: sources.length ? [...new Set(sources)] : null }
}

/** `?from=&to=` of a report: both required, from ≤ to, at most ten years. */
export function parsePeriod(search: URLSearchParams): ReportPeriod | FieldError {
  const from = search.get('from')
  const to = search.get('to')
  if (!isDate(from)) return { error: 'Tanggal awal tidak valid.', field: 'from' }
  if (!isDate(to)) return { error: 'Tanggal akhir tidak valid.', field: 'to' }
  if (from > to) return { error: 'Tanggal awal setelah tanggal akhir.', field: 'from' }
  if (Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 10) return { error: 'Periode maks. 10 tahun.', field: 'from' }
  return { from, to }
}

// ---- Books settings ----

/** The books' facts an admin may change after setup (the base currency and start date only while nothing is recorded). */
export type BooksUpdate = { baseCurrency: string; booksStartDate: string; fiscalStartMonth: number; timezone: string }

export function parseBooksUpdate(value: unknown): BooksUpdate | FieldError {
  const parsed = parseSetup({ ...(value && typeof value === 'object' ? value : {}), template: Object.keys(TEMPLATES)[0] })
  if ('error' in parsed) return parsed
  const { template: _, ...update } = parsed
  return update
}

/** What the command palette finds as one types. */
export type SearchHit = { kind: 'account' | 'journal'; id: number; label: string; description: string }
