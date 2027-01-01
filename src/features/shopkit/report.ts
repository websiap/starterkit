// Laporan Penjualan: the query, the answer, and the labels. Pure: shared by the admin page, the routes, and the
// Durable Object (reports.ts).
import type { DeliverySetup } from './shipping'
import { DISPLAY_PAYMENT_METHOD_LABELS, type DisplayPaymentMethod } from './payment'

/** Data (Berdu's): Produk dikurangi Diskon / Harga Total / Laba dikurangi Diskon / Jumlah Order. */
export type ReportData = 'products' | 'total' | 'profit' | 'orders'
export const REPORT_DATA_LABELS: Record<ReportData, string> = {
  products: 'Produk dikurangi Diskon', total: 'Harga Total', profit: 'Laba dikurangi Diskon', orders: 'Jumlah Order',
}
export type ReportPayment = 'valid' | 'paid' | 'unpaid' | 'cod' | 'refunded' | 'all'
export const REPORT_PAYMENT_LABELS: Record<ReportPayment, string> = {
  valid: 'Semua kecuali gagal', paid: 'Terbayar', unpaid: 'Belum Dibayar', cod: 'Bayar di Tempat', refunded: 'Telah direfund', all: 'Semua status',
}
export type ReportShipping = 'all' | 'unshipped' | 'shipped' | 'delivered' | 'returned'
export const REPORT_SHIPPING_LABELS: Record<ReportShipping, string> = {
  all: 'Semua', unshipped: 'Belum Dikirim', shipped: 'Terkirim', delivered: 'Semua Sampai', returned: 'Retur',
}
export type ReportMethod = 'all' | DisplayPaymentMethod
export const REPORT_METHOD_LABELS: Record<ReportMethod, string> = { all: 'Semua metode', ...DISPLAY_PAYMENT_METHOD_LABELS }

/** Payment statuses that count as a failed order, left out of "Semua kecuali gagal" and of Home's sales. */
export const FAILED_STATUSES = ['failed', 'rejected', 'cancelled', 'expired', 'refunded'] as const

export type ReportQuery = {
  /** Whole days in the store's time zone, `YYYY-MM-DD`, both included. */
  from: string; to: string
  data: ReportData; payment: ReportPayment; shipping: ReportShipping; method: ReportMethod
  /** Per-product report: only this product's items count. */
  product: string | null
  /** Only orders with this Label status (Order Custom Labels). */
  label: number | null
}

export type ReportPoint = { key: string; value: number; orders: number }
/** One row of a breakdown: its value in the chosen Data, the pieces sold, and the orders it is in. */
export type ReportRow = { key: string; label: string; value: number; qty: number; orders: number }
export type SalesReport = {
  query: ReportQuery
  /** Days, or months when the period is longer than 62 days. */
  bucket: 'day' | 'month'
  series: ReportPoint[]
  totals: { value: number; orders: number; qty: number; total: number; products: number; profit: number; balanceUsed: number }
  byProduct: ReportRow[]; byVariation: ReportRow[]; byCustomer: ReportRow[]; byProvince: ReportRow[]
}

export const REPORT_MAX_DAYS = 366
export const BREAKDOWN_ROWS = 20
const DAY = /^\d{4}-\d{2}-\d{2}$/
const pick = <T extends string>(value: string | null, labels: Record<T, string>, fallback: T): T | null =>
  value === null || value === '' ? fallback : value in labels ? value as T : null

/** The query from the URL; `today` (the store's date) fills the default period, the last 30 days. Null when invalid. */
export function parseReportQuery(params: URLSearchParams, today: string): ReportQuery | null {
  const to = params.get('to') || today
  const from = params.get('from') || addDays(to, -29)
  if (!DAY.test(from) || !DAY.test(to) || !validDay(from) || !validDay(to) || from > to || daysBetween(from, to) >= REPORT_MAX_DAYS) return null
  const data = pick(params.get('data'), REPORT_DATA_LABELS, 'products')
  const payment = pick(params.get('payment'), REPORT_PAYMENT_LABELS, 'valid')
  const shipping = pick(params.get('shipping'), REPORT_SHIPPING_LABELS, 'all')
  const method = pick(params.get('method'), REPORT_METHOD_LABELS, 'all')
  const product = params.get('product') || null
  const labelText = params.get('label') || ''
  const label = /^[1-9]\d{0,9}$/.test(labelText) ? Number(labelText) : null
  if (labelText && label === null) return null
  if (!data || !payment || !shipping || !method || (product !== null && !/^P-[A-Za-z0-9]{5,20}$/.test(product))) return null
  return { from, to, data, payment, shipping, method, product, label }
}

const validDay = (day: string) => new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** The store's date of a moment, `YYYY-MM-DD`. */
export function dayIn(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
}

/** The moment a store date starts, in its time zone. */
export function dayStart(day: string, timeZone: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`)
  let guess = utc
  // Two rounds settle the offset, even across a daylight-saving change.
  for (let i = 0; i < 2; i++) guess = utc - offsetAt(guess, timeZone)
  return guess
}

function offsetAt(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(ms))
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(ms / 1000) * 1000
}

/** The province of a region label ("Kecamatan, Kota, Provinsi"). */
export const provinceOf = (regionLabel: string) => regionLabel.split(',').at(-1)?.trim() || 'Tidak diketahui'

/** Home's figures. */
export type HomeFigures = {
  today: { total: number; orders: number; balanceUsed: number }
  week: { total: number; orders: number; balanceUsed: number }
  needs: { confirmable: number; unshipped: number; refund: number }
}
/** The figures a staff account may see; null for the others. */
export type HomeView = { [K in keyof HomeFigures]: HomeFigures[K] | null } & {
  /** What buyers need before they can order physical goods; also null for a store that sells only digital products. */
  delivery: DeliverySetup | null
  /** Waiting reward redemptions for staff with `point.view`; omitted while points are off and none wait. */
  redemptionsWaiting?: number | null
  /** Ready affiliate commissions awaiting payout (from Tanggal Pencairan through end of month, `affiliate.payout` only). */
  payoutsWaiting?: number | null
}
