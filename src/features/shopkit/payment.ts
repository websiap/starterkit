// Payment methods: bank transfer with kode unik, Pembayaran Online (Duitku), and Bayar di Tempat. Pure: the settings form, its check, and the kode
// unik the order write picks.
import type { FieldErrors } from './contract'

export type PaymentMethod = 'transfer' | 'online' | 'cod'
export type DisplayPaymentMethod = PaymentMethod | 'balance'
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = { transfer: 'Transfer Bank', online: 'Pembayaran Online', cod: 'Bayar di Tempat' }
export const DISPLAY_PAYMENT_METHOD_LABELS: Record<DisplayPaymentMethod, string> = { ...PAYMENT_METHOD_LABELS, balance: 'Saldo' }
export const PAYMENT_METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]
export const isPaymentMethod = (value: unknown): value is PaymentMethod => PAYMENT_METHODS.includes(value as PaymentMethod)
export const isCheckoutPayment = (value: unknown): value is DisplayPaymentMethod => value === 'balance' || isPaymentMethod(value)

/** Single rule for the payment method shown on screens, filters, reports, exports, and emails. */
export const effectivePaymentMethod = (method: PaymentMethod, balanceFull: number | boolean): DisplayPaymentMethod =>
  balanceFull ? 'balance' : method
/** SQL twin of `effectivePaymentMethod` (expects table alias `o`). */
export const ORDER_METHOD_SQL = "CASE WHEN o.balance_full = 1 THEN 'balance' ELSE o.payment_method END"

/** Single rule for Sisa bayar (`total - balance_used`, never below 0; null while awaiting shipping cost). */
export const dueOf = (total: number | null, balanceUsed = 0): number | null =>
  total === null ? null : Math.max(0, total - balanceUsed)
/** SQL twin of `dueOf` (expects table alias `o`). */
export const ORDER_DUE_SQL = 'CASE WHEN o.total IS NULL THEN NULL ELSE MAX(0, o.total - o.balance_used) END'

/**
 * Most rupiah refundable or countable as paid value for an order. When held balance already returned to the customer
 * (`balanceState === 'returned'`), only cash/online money received (`total - balanceUsed`) may be refunded or counted.
 */
export const refundableTotalOf = (total: number | null, balanceUsed = 0, balanceState: 'none' | 'held' | 'returned' = 'none'): number | null =>
  balanceState === 'returned' ? dueOf(total, balanceUsed) : total

const CLOSED_UNPAID_STATUSES = new Set(['cancelled', 'rejected', 'expired', 'failed', 'refunded'])
const WAITING_PAYMENT_STATUSES = new Set(['unpaid', 'confirmable', 'awaiting_shipping_cost', 'cod', 'processing'])
const PAID_MONEY_STATUSES = new Set(['paid', 'refund_requested', 'refund_rejected'])

/** True when a COD order came back (`Retur Diterima`): nothing left to collect or pay. */
export const isCodReturned = (paymentStatus: string, shippingStatus?: string): boolean =>
  paymentStatus === 'cod' && shippingStatus === 'return_received'
/** True once an order has ended with nothing left to pay and its held balance already went back. */
export const isBalanceClosed = (paymentStatus: string, balanceState?: 'none' | 'held' | 'returned', shippingStatus?: string): boolean =>
  balanceState === 'returned' && (CLOSED_UNPAID_STATUSES.has(paymentStatus) || isCodReturned(paymentStatus, shippingStatus))
/** True while an order still waits for money from the buyer. */
export const isAwaitingPayment = (paymentStatus: string, shippingStatus?: string): boolean =>
  WAITING_PAYMENT_STATUSES.has(paymentStatus) && !isCodReturned(paymentStatus, shippingStatus)
/** True once the order's money came in (`paid`, `refund_requested`, `refund_rejected`). */
export const isMoneyReceived = (paymentStatus: string): boolean => PAID_MONEY_STATUSES.has(paymentStatus)

/**
 * What the buyer still has to pay right now:
 * - While waiting (`unpaid`, `confirmable`, `awaiting_shipping_cost`, `cod` unless returned, `processing`): `dueOf(total, balanceUsed)`.
 * - Once money arrived (`paid`, `refund_requested`, `refund_rejected`): `0`.
 * - Once closed (`cancelled`, `rejected`, `expired`, `failed`, `refunded`, returned `cod`): `null`.
 * Keep `dueOf` for Duitku and staff payment-amount comparisons (the cash/online portion of the order).
 */
export const amountToPayOf = (
  paymentStatus: string,
  total: number | null,
  balanceUsed = 0,
  _balanceState: 'none' | 'held' | 'returned' = 'none',
  shippingStatus?: string,
): number | null => {
  if (isAwaitingPayment(paymentStatus, shippingStatus)) return dueOf(total, balanceUsed)
  if (PAID_MONEY_STATUSES.has(paymentStatus)) return 0
  return null
}

/**
 * Single rule for splitting a refund amount (balance first, up to remaining held balance; rest is money).
 * When `balanceState !== 'held'` or the customer account was deleted (`!hasCustomer`), returns all money.
 */
export function splitRefund(
  amount: number,
  balanceUsed: number,
  balanceState: 'none' | 'held' | 'returned',
  prevItemBalance: number,
  hasCustomer: boolean,
): { toBalance: number; toMoney: number; balanceLeft: number } {
  const safe = Math.max(0, amount)
  const balanceLeft = balanceState === 'held' && hasCustomer ? Math.max(0, balanceUsed - prevItemBalance) : 0
  const toBalance = Math.min(safe, balanceLeft)
  return { toBalance, toMoney: safe - toBalance, balanceLeft }
}

/** The least Duitku takes, in rupiah. */
export const ONLINE_MIN = 10_000

export type UniqueCodeMode = 'add' | 'subtract' | 'off'
export const UNIQUE_CODE_MODES: { value: UniqueCodeMode; label: string }[] = [
  { value: 'add', label: 'Penambahan' },
  { value: 'subtract', label: 'Pengurangan' },
  { value: 'off', label: 'Tidak dipakai' },
]

export type BankAccount = { id: number | null; bank: string; name: string; number: string }
export type PaymentSettings = {
  bankTransfer: boolean
  instructions: string
  uniqueCode: UniqueCodeMode
  uniqueCodeMax: number
  accounts: BankAccount[]
  cod: boolean
  codNote: string
  /** Pembayaran Online is offered, once Duitku is set up. */
  online: boolean
}
/** With what the store's Duitku settings are: the mode, or null when the code or key is missing. Never the key. */
export type PaymentSettingsView = PaymentSettings & { duitku: 'sandbox' | 'production' | null }

export const PAYMENT_LIMITS = { accounts: 10, bank: 40, name: 80, number: 30, instructions: 1000, codNote: 300, uniqueCodeMax: 999 } as const
export const BANKS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'BTN', 'Danamon', 'OCBC', 'Bank Jago', 'SeaBank', 'blu by BCA Digital', 'Jenius']

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export function parsePaymentSettings(value: unknown): { value: PaymentSettings } | FieldErrors {
  if (!isRecord(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const L = PAYMENT_LIMITS
  const errors: Record<string, string> = {}
  const bankTransfer = value.bankTransfer === true
  const instructions = text(value.instructions)
  if (instructions.length > L.instructions) errors.instructions = `Instruksi maks. ${L.instructions} karakter.`
  const uniqueCode = UNIQUE_CODE_MODES.find((m) => m.value === value.uniqueCode)?.value
  if (!uniqueCode) errors.uniqueCode = 'Pilih cara memakai kode unik.'
  const max = value.uniqueCodeMax
  if (!Number.isInteger(max) || (max as number) < 1 || (max as number) > L.uniqueCodeMax) errors.uniqueCodeMax = `Nilai maksimal 1 sampai ${L.uniqueCodeMax}.`
  const codNote = text(value.codNote)
  if (codNote.length > L.codNote) errors.codNote = `Catatan maks. ${L.codNote} karakter.`

  const accounts: BankAccount[] = []
  if (!Array.isArray(value.accounts) || value.accounts.length > L.accounts) errors.accounts = `Maks. ${L.accounts} rekening.`
  else for (const [i, raw] of value.accounts.entries()) {
    const id = isRecord(raw) && Number.isInteger(raw.id) ? raw.id as number : null
    const bank = isRecord(raw) ? text(raw.bank) : '', name = isRecord(raw) ? text(raw.name) : '', number = isRecord(raw) ? text(raw.number) : ''
    if (!bank || !name || !number || bank.length > L.bank || name.length > L.name || number.length > L.number) { errors.accounts = `Rekening ke-${i + 1}: isi nama bank, nama pemilik, dan nomor rekening.`; break }
    if (!/^[\d -]+$/.test(number)) { errors.accounts = `Rekening ke-${i + 1}: nomor rekening hanya angka, spasi, dan tanda hubung.`; break }
    accounts.push({ id, bank, name, number })
  }
  if (!errors.accounts && bankTransfer && accounts.length === 0) errors.accounts = 'Tambahkan paling tidak satu rekening, atau matikan Transfer Bank.'
  if (Object.keys(errors).length) return { errors }
  return { value: { bankTransfer, instructions, uniqueCode: uniqueCode!, uniqueCodeMax: max as number, accounts, cod: value.cod === true, codNote, online: value.online === true } }
}

/**
 * A kode unik from 1 to `max` that no unpaid order holds: starts at a random code and walks up, wrapping around.
 * Null when every code is taken (the order then goes without one).
 */
export function pickUniqueCode(taken: Set<number>, max: number, random: () => number = Math.random): number | null {
  const start = Math.floor(random() * max) + 1
  for (let i = 0; i < max; i++) {
    const code = ((start - 1 + i) % max) + 1
    if (!taken.has(code)) return code
  }
  return null
}

/** The amount to transfer. Subtracting never takes the total below what remains after the code (at least 1 rupiah). */
export function applyUniqueCode(amount: number, code: number | null, mode: UniqueCodeMode): { uniqueCode: number; total: number } {
  if (!code || mode === 'off') return { uniqueCode: 0, total: amount }
  if (mode === 'add') return { uniqueCode: code, total: amount + code }
  return amount - code >= 1 ? { uniqueCode: -code, total: amount - code } : { uniqueCode: 0, total: amount }
}
