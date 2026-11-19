// Shapes and validation shared by the banking plugin's server, routes, and pages. Pure.
import { isDate, type FieldError } from '@/features/ledger/contract'

// ---- Cash and bank transactions ----

/**
 * The five kinds of money movement that are not a sale or a purchase. `account_id` is always the cash or bank account
 * the money enters or leaves; for a transfer it is where the money leaves and `counter_account_id` where it arrives.
 */
export const TRANSACTION_KINDS = ['money_in', 'money_out', 'transfer', 'owner_contribution', 'owner_drawing'] as const
export type TransactionKind = typeof TRANSACTION_KINDS[number]

export const KIND_LABELS: Record<TransactionKind, string> = {
  money_in: 'Uang masuk',
  money_out: 'Uang keluar',
  transfer: 'Transfer antar akun',
  owner_contribution: 'Setoran modal',
  owner_drawing: 'Prive',
}

/** Money comes into `account_id` for these kinds; it leaves it for the others. */
export const isIncoming = (kind: TransactionKind) => kind === 'money_in' || kind === 'owner_contribution'

export type BankTransactionSummary = {
  id: number
  number: string
  kind: TransactionKind
  date: string
  account_id: number
  account_name: string
  counter_account_id: number
  counter_account_name: string
  contact_id: number | null
  contact_name: string | null
  amount: number
  reference: string
  memo: string
}

export type BankTransaction = BankTransactionSummary & {
  currency_code: string
  exchange_rate: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
}

export type BankTransactionInput = {
  kind: TransactionKind
  number: string
  date: string
  accountId: number
  counterAccountId: number
  contactId: number | null
  amount: number
  reference: string
  memo: string
  version?: number
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) ? value.trim() : null)
const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** The body of `POST /api/bank-transactions` and `PUT /api/bank-transactions/:id`. */
export function parseBankTransaction(value: unknown): BankTransactionInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { kind, number = '', date, accountId, counterAccountId, contactId = null, amount, reference = '', memo = '', version } = value as Record<string, unknown>
  if (typeof kind !== 'string' || !(TRANSACTION_KINDS as readonly string[]).includes(kind)) return { error: 'Jenis transaksi tidak valid.', field: 'kind' }
  const numberText = text(number, 30)
  if (numberText === null) return { error: 'Nomor maks. 30 karakter.', field: 'number' }
  if (!isDate(date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  const transfer = kind === 'transfer'
  if (!positiveId(accountId)) return { error: transfer ? 'Pilih akun asal.' : 'Pilih akun kas atau bank.', field: 'accountId' }
  if (!positiveId(counterAccountId)) return { error: transfer ? 'Pilih akun tujuan.' : 'Pilih akun.', field: 'counterAccountId' }
  if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: 'contactId' }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1) return { error: 'Jumlah harus lebih dari nol.', field: 'amount' }
  const referenceText = text(reference, 100)
  if (referenceText === null) return { error: 'Referensi maks. 100 karakter.', field: 'reference' }
  const memoText = text(memo, 500)
  if (memoText === null) return { error: 'Keterangan maks. 500 karakter.', field: 'memo' }
  if (version !== undefined && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  return {
    kind: kind as TransactionKind, number: numberText, date, accountId, counterAccountId, contactId: contactId as number | null, amount,
    reference: referenceText, memo: memoText, ...(version === undefined ? {} : { version }),
  }
}

// ---- Overview ----

/** A cash or bank account on the Kas & Bank page. */
export type BankAccountCard = {
  id: number
  code: string
  name: string
  type: 'cash' | 'bank'
  active: boolean
  balance: number
  /** Statement lines still to categorize, match, or exclude. */
  new_lines: number
  /** The balance on the latest pasted line that has one, and its date; null without such a line. */
  statement_balance: number | null
  statement_date: string | null
}

// ---- Search ----

export type BankingHit = { kind: 'bank_transaction'; id: number; label: string; description: string }

// ---- Bank statements ----

export const STATEMENT_STATUSES = ['new', 'categorized', 'matched', 'excluded'] as const
export type StatementStatus = typeof STATEMENT_STATUSES[number]

export const STATUS_LABELS: Record<StatementStatus, string> = { new: 'Baru', categorized: 'Dikategorikan', matched: 'Dicocokkan', excluded: 'Dikecualikan' }

/** One pasted line of a bank statement. `amount` is signed: + money in, − money out. */
export type StatementLineRow = {
  id: number
  account_id: number
  batch_id: number
  date: string
  description: string
  reference: string
  amount: number
  balance: number | null
  /** As read: a categorized or matched line whose source no longer posts its amount to the account reads as `new`. */
  status: StatementStatus
  /** True when the line was categorized or matched but its source changed or went (the source fields still name it). */
  broken: boolean
  source_type: string | null
  source_id: number | null
  source_number: string | null
  rule_id: number | null
}

/** The status tabs' counts of one account's statement, the balance of its latest line that has one, and the books' balance on that date. */
export type StatementSummary = Record<StatementStatus | 'all', number> & {
  balance: number | null
  balance_date: string | null
  /** The account's balance in the books on `balance_date` (all entries dated on or before it), to compare with `balance`. */
  books_balance: number | null
}

/**
 * A source that can be matched to a statement line: its entries on the line's account add up to the line's amount and no
 * other line of that account is linked to it. `suggested` is within MATCH_DAYS of the line's date; `mentioned` is when
 * the line's description or reference holds the source's number.
 */
export type MatchCandidate = { source_type: string; source_id: number; number: string | null; date: string; memo: string; amount: number; days: number; suggested: boolean; mentioned: boolean }
/** A contact whose name appears in the line's description: a customer for money in, a vendor for money out. */
export type MatchContact = { id: number; name: string }
export type MatchCandidates = { candidates: MatchCandidate[]; contact: MatchContact | null }
export const MATCH_DAYS = 7

/** `{ sourceType, sourceId }`: the source a line is matched to. */
export function parseMatch(value: unknown): { sourceType: string; sourceId: number } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { sourceType, sourceId } = value as Record<string, unknown>
  if (typeof sourceType !== 'string' || !/^[a-z_]{1,40}$/.test(sourceType) || !positiveId(sourceId)) return { error: 'Pilih transaksi yang dicocokkan.', field: 'source' }
  return { sourceType, sourceId }
}

const MAX_LINES_AT_ONCE = 200

function parseLineIds(value: unknown): number[] | FieldError {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Pilih minimal satu baris mutasi.', field: 'lineIds' }
  if (value.length > MAX_LINES_AT_ONCE) return { error: `Paling banyak ${MAX_LINES_AT_ONCE} baris sekaligus.`, field: 'lineIds' }
  if (!value.every(positiveId)) return { error: 'Baris mutasi tidak valid.', field: 'lineIds' }
  return value as number[]
}

/** `{ lineIds, counterAccountId, contactId?, memo? }`: categorize the lines into one account. */
export function parseCategorize(value: unknown): { lineIds: number[]; counterAccountId: number; contactId: number | null; memo: string } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { lineIds, counterAccountId, contactId = null, memo = '' } = value as Record<string, unknown>
  const ids = parseLineIds(lineIds)
  if ('error' in ids) return ids
  if (!positiveId(counterAccountId)) return { error: 'Pilih akun.', field: 'counterAccountId' }
  if (contactId !== null && !positiveId(contactId)) return { error: 'Kontak tidak valid.', field: 'contactId' }
  const memoText = text(memo, 500)
  if (memoText === null) return { error: 'Keterangan maks. 500 karakter.', field: 'memo' }
  return { lineIds: ids, counterAccountId, contactId: contactId as number | null, memo: memoText }
}

/** `{ lineIds }`: lines to exclude. */
export function parseLineSelection(value: unknown): { lineIds: number[] } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const ids = parseLineIds((value as Record<string, unknown>).lineIds)
  return 'error' in ids ? ids : { lineIds: ids }
}
