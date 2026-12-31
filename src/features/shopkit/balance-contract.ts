// Pure types and validators for Paket B Stage 2: Saldo Pelanggan (shared between browser and Worker).
import type { FieldErrors } from './contract'

export const BALANCE_ADJUST_MAX = 10_000_000
export const BALANCE_REASON_MIN = 5
export const BALANCE_REASON_MAX = 200
export const BALANCE_MONTHS_MIN = 1
export const BALANCE_MONTHS_MAX = 60
export const BALANCE_MONTHS_DEFAULT = 12
export const BALANCE_EXPIRING_DAYS = 30
export const BALANCE_REENABLE_MIN_DAYS = 30

/** Adds `months` calendar months to `YYYY-MM-DD`, clamping to the target month's last day (e.g. 31 Jan + 1 = 28/29 Feb). */
export function addMonthsClamped(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + months
  const targetY = Math.floor(total / 12)
  const targetM = (total % 12) + 1
  const lastDay = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate()
  return `${String(targetY).padStart(4, '0')}-${String(targetM).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`
}

/** Whether a balance row is past its last usable day (never expires while Saldo Pelanggan is off). */
export function isBalanceExpired(validUntil: string | null, today: string, enabled: boolean): boolean {
  return enabled && validUntil !== null && today > validUntil
}

/** Single shared rule for usable balance: 0 once `validUntil` has passed while enabled. */
export function effectiveBalanceAmount(amount: number, validUntil: string | null, today: string, enabled: boolean): number {
  if (amount <= 0) return 0
  return isBalanceExpired(validUntil, today, enabled) ? 0 : amount
}

/** New `valid_until` after a credit: `max(currentIfActive, addMonthsClamped(today, months))`. Never moves earlier. */
export function nextBalanceValidUntil(
  currentAmount: number,
  currentValidUntil: string | null,
  today: string,
  months: number,
  enabled: boolean,
): string {
  const proposed = addMonthsClamped(today, months)
  const active = effectiveBalanceAmount(currentAmount, currentValidUntil, today, enabled) > 0
  if (active && currentValidUntil !== null && currentValidUntil > proposed) return currentValidUntil
  return proposed
}

/** Formats `YYYY-MM-DD` in Indonesian long form (`31 Januari 2027`). */
export function formatBalanceDate(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export type BalanceEntryKind = 'staff' | 'point_convert' | 'commission' | 'order_pay' | 'order_return' | 'refund' | 'expire'

export const BALANCE_KIND_LABELS: Record<BalanceEntryKind, string> = {
  staff: 'Diubah toko',
  point_convert: 'Tukar poin',
  commission: 'Komisi afiliasi',
  order_pay: 'Pembayaran pesanan',
  order_return: 'Pengembalian pesanan',
  refund: 'Refund',
  expire: 'Kedaluwarsa',
}

export type AdjustBalanceInput = {
  direction: 'add' | 'subtract'
  amount: number
  reason: string
  seen: number
}

export function parseBalanceSettingsPayload(value: unknown): { value: { enabled: boolean; months?: number; allowPartial?: boolean } } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.enabled !== 'boolean') return null
  if (v.allowPartial !== undefined && typeof v.allowPartial !== 'boolean') return null
  if (v.months === undefined) return { value: { enabled: v.enabled, ...(v.allowPartial !== undefined ? { allowPartial: v.allowPartial } : {}) } }
  if (typeof v.months !== 'number' || !Number.isInteger(v.months) || v.months < BALANCE_MONTHS_MIN || v.months > BALANCE_MONTHS_MAX) {
    return { errors: { months: `Isi masa berlaku antara ${BALANCE_MONTHS_MIN} sampai ${BALANCE_MONTHS_MAX} bulan.` } }
  }
  return { value: { enabled: v.enabled, months: v.months, ...(v.allowPartial !== undefined ? { allowPartial: v.allowPartial } : {}) } }
}

export function parseAdjustBalancePayload(value: unknown): { value: AdjustBalanceInput } | FieldErrors | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const direction = v.direction === 'add' ? 'add' : v.direction === 'subtract' ? 'subtract' : null
  if (!direction) return null
  if (typeof v.seen !== 'number' || !Number.isInteger(v.seen) || v.seen < 0) return null
  const errors: Record<string, string> = {}
  const amount = v.amount
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > BALANCE_ADJUST_MAX) {
    errors.amount = 'Isi jumlah antara Rp1 sampai Rp10.000.000.'
  }
  const reason = typeof v.reason === 'string' ? v.reason.trim() : ''
  if (reason.length < BALANCE_REASON_MIN || reason.length > BALANCE_REASON_MAX) {
    errors.reason = `Isi alasan (${BALANCE_REASON_MIN}–${BALANCE_REASON_MAX} karakter).`
  }
  if (Object.keys(errors).length) return { errors }
  return { value: { direction, amount: amount as number, reason, seen: v.seen } }
}

export type BalanceSettingsView = {
  enabled: boolean
  allowPartial: boolean
  months: number
  today: string
  totalHeld: number
  customerCount: number
  expiring30: { count: number; amount: number }
}

export type BalanceCustomerRow = {
  code: string
  name: string
  email: string
  amount: number
  validUntil: string | null
  updatedAt: number
}

export type BalanceMonthlyRow = {
  month: string
  kind: BalanceEntryKind
  inAmount: number
  outAmount: number
}

export type BalanceOverview = BalanceSettingsView & {
  customers: { items: BalanceCustomerRow[]; total: number; page: number; pageSize: number }
  monthly: BalanceMonthlyRow[]
}

export type BalanceReconcileResult = {
  ok: boolean
  checkedCustomers: number
  checkedEntries: number
  differences: string[]
}

export type CustomerBalanceEntry = {
  id: number
  delta: number
  after: number
  kind: BalanceEntryKind
  orderNumber: string | null
  reason: string
  actor: string | null
  at: number
}

export type CustomerBalanceView = {
  enabled: boolean
  months: number
  today: string
  canHoldBalance: boolean
  amount: number
  validUntil: string | null
  history: { items: CustomerBalanceEntry[]; total: number; page: number; pageSize: number }
}

export type StoreBalanceEntry = {
  id: number
  delta: number
  after: number
  kind: BalanceEntryKind
  orderNumber: string | null
  orderUrl: string | null
  reason: string
  at: number
}

export type StoreBalanceView = {
  asStaff: boolean
  enabled: boolean
  today: string
  amount: number
  validUntil: string | null
  history: { items: StoreBalanceEntry[]; page: number; pageSize: number; hasMore: boolean }
}
