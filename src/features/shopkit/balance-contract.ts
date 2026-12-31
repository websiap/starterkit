// Pure types and validators for Paket B Stage 2: Saldo Pelanggan (shared between browser and Worker).
import type { FieldErrors } from './contract'

export const BALANCE_ADJUST_MAX = 10_000_000
export const BALANCE_REASON_MIN = 5
export const BALANCE_REASON_MAX = 200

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

export function parseBalanceSettingsPayload(value: unknown): { value: { enabled: boolean } } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.enabled !== 'boolean') return null
  return { value: { enabled: v.enabled } }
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
  totalHeld: number
  customerCount: number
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
  reason: string
  at: number
}

export type StoreBalanceView = {
  asStaff: boolean
  enabled: boolean
  amount: number
  validUntil: string | null
  history: { items: StoreBalanceEntry[]; page: number; pageSize: number; hasMore: boolean }
}
