// Vouchers (SPEC 12), browser-safe: the admin form's rules, and what a voucher takes off a subtotal. The checkout's
// live summary and the order write use the same `voucherDiscount`, so the buyer sees what the order will charge. The
// approach (one pure evaluation, its messages in the buyer's words) is shopkit's discounts.ts, cut to one voucher per order.
import type { Result } from './contract'
import { rp } from './product'
import { dayOf } from './time'

export type VoucherKind = 'percent' | 'amount'
export const VOUCHER_KINDS: Record<VoucherKind, string> = { percent: 'Persentase', amount: 'Nominal' }

export const VOUCHER_LIMITS = { name: 60, value: 100_000_000 }
const CODE = /^[A-Z0-9]{3,20}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

export const VOUCHER_MESSAGES = {
  name: 'Nama wajib diisi.',
  nameLong: `Nama maksimal ${VOUCHER_LIMITS.name} karakter.`,
  code: 'Kode 3 sampai 20 huruf atau angka.',
  taken: 'Kode sudah dipakai.',
  percent: 'Persentase 1 sampai 100.',
  amount: 'Nominal potongan wajib diisi.',
  number: 'Angka tidak valid.',
  day: 'Tanggal tidak valid.',
  window: 'Tanggal berakhir harus setelah tanggal mulai.',
  product: 'Produk tidak ditemukan.',
  // At checkout.
  missing: 'Voucher tidak ditemukan.',
  over: 'Voucher sudah tidak berlaku.',
  quota: 'Kuota voucher habis.',
  minimum: (n: number) => `Minimal belanja ${rp(n)}.`,
  notFor: 'Voucher tidak berlaku untuk produk ini.',
  limited: 'Terlalu banyak percobaan. Coba lagi nanti.',
} as const

/** The form as saved. Days are `YYYY-MM-DD` in the store's time zone, both ends included; null leaves an end open. */
export type VoucherInput = {
  name: string; code: string; kind: VoucherKind; value: number; maxAmount: number | null; minTotal: number; quota: number | null
  startDay: string | null; endDay: string | null; productIds: number[]; shown: boolean
}
/** One voucher in the admin list; `used` counts orders that hold it (not cancelled, not expired). */
export type Voucher = VoucherInput & { id: number; used: number }
export type VoucherList = { vouchers: Voucher[]; products: { id: number; title: string }[]; today: string }

/** What the buyer's checkout needs to compute a voucher's discount. */
export type VoucherTerms = { code: string; name: string; kind: VoucherKind; value: number; maxAmount: number | null; minTotal: number }
/** A voucher shown on a product page, with its days so a cached page still hides it once it ends. */
export type ShownVoucher = VoucherTerms & { startDay: string | null; endDay: string | null }

export const normalizeCode = (code: unknown) => (typeof code === 'string' ? code.trim().toUpperCase() : '')

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const fail = (error: string) => ({ ok: false, error }) as const

/** A whole number of rupiah from a JSON number or digits as typed (dots allowed); null when empty, NaN when bad. */
function amountOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,12}$/.test(v.replace(/\./g, '')) ? Number(v.replace(/\./g, '')) : NaN
  return Number.isSafeInteger(n) && n >= 0 && n <= VOUCHER_LIMITS.value ? n : NaN
}

function readDay(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !DAY.test(v)) return undefined
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : undefined
}

/** Reads and checks the admin form (SPEC 12). Whether the code is taken and the products exist is the write's. */
export function readVoucher(raw: unknown): Result<VoucherInput> {
  const M = VOUCHER_MESSAGES
  const r = isRecord(raw) ? raw : {}
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name) return fail(M.name)
  if (name.length > VOUCHER_LIMITS.name) return fail(M.nameLong)
  const code = normalizeCode(r.code)
  if (!CODE.test(code)) return fail(M.code)
  const kind: VoucherKind = r.kind === 'amount' ? 'amount' : 'percent'
  const value = amountOf(r.value)
  if (kind === 'percent' && (value === null || Number.isNaN(value) || value < 1 || value > 100)) return fail(M.percent)
  if (kind === 'amount' && (value === null || Number.isNaN(value) || value < 1)) return fail(M.amount)
  const maxAmount = kind === 'percent' ? amountOf(r.maxAmount) : null
  const minTotal = amountOf(r.minTotal)
  const quota = amountOf(r.quota)
  if (Number.isNaN(maxAmount) || Number.isNaN(minTotal) || Number.isNaN(quota)) return fail(M.number)
  const startDay = readDay(r.startDay), endDay = readDay(r.endDay)
  if (startDay === undefined || endDay === undefined) return fail(M.day)
  if (startDay && endDay && endDay < startDay) return fail(M.window)
  const ids = Array.isArray(r.productIds) ? r.productIds : []
  if (ids.length > 500 || !ids.every((id) => Number.isSafeInteger(id) && (id as number) > 0)) return fail(M.product)
  return { ok: true, value: {
    name, code, kind, value: value!, maxAmount: maxAmount || null, minTotal: minTotal ?? 0, quota: quota || null, startDay, endDay,
    productIds: [...new Set(ids as number[])], shown: r.shown !== false,
  } }
}

/**
 * What a voucher takes off a subtotal: 0 below its minimum; a percentage rounds down and stops at its maximum; never
 * more than the subtotal (SPEC 12). A total between Rp1 and Rp999 cannot be paid by any method (order.ts), so the
 * discount then leaves Rp1.000.
 */
export function voucherDiscount(terms: VoucherTerms, subtotal: number): number {
  if (subtotal <= 0 || subtotal < terms.minTotal) return 0
  let d = terms.kind === 'percent' ? Math.floor((subtotal * terms.value) / 100) : terms.value
  if (terms.kind === 'percent' && terms.maxAmount !== null) d = Math.min(d, terms.maxAmount)
  d = Math.min(d, subtotal)
  const left = subtotal - d
  return left > 0 && left < 1000 ? Math.max(0, subtotal - 1000) : d
}

/** Whether a voucher runs on `today` (`YYYY-MM-DD`, store time zone). */
export const voucherRuns = (v: { startDay: string | null; endDay: string | null }, today: string) =>
  (v.startDay === null || v.startDay <= today) && (v.endDay === null || today <= v.endDay)

/** The shown vouchers that run today in the store's time zone (a cached product page holds their days). */
export const runningVouchers = (data: { vouchers: ShownVoucher[]; zone: string }, now = Date.now()): ShownVoucher[] => {
  const today = dayOf(now, data.zone)
  return data.vouchers.filter((v) => voucherRuns(v, today))
}

/** "10% (maks. Rp20.000)" or "Rp5.000", for lists and the product page. */
export const voucherValue = (v: Pick<VoucherTerms, 'kind' | 'value' | 'maxAmount'>) =>
  v.kind === 'percent' ? `${v.value}%${v.maxAmount ? ` (maks. ${rp(v.maxAmount)})` : ''}` : rp(v.value)

export const termsOf = (v: VoucherInput): VoucherTerms =>
  ({ code: v.code, name: v.name, kind: v.kind, value: v.value, maxAmount: v.maxAmount, minTotal: v.minTotal })
