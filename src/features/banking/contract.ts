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
}

// ---- Search ----

export type BankingHit = { kind: 'bank_transaction'; id: number; label: string; description: string }
