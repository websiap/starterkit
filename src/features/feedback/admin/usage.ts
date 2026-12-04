// Sums and formats for the AI usage report (`/admin/feedback/ai` and the product's `ai` section). Pure, browser code.
import { usageCost, type AiPrice, type AiUsagePeriod, type AiUsageReport, type AiUsageRow } from '@/features/feedback/contract'

/** Vectorize's stored dimensions included in the Workers Free and Paid plans (per account, every index together). */
export const VECTORIZE_FREE_DIMENSIONS = 5_000_000
export const VECTORIZE_PAID_DIMENSIONS = 10_000_000

/** The report's address for a period, in the browser's time zone. */
export const usageKey = (days: AiUsagePeriod) => `/api/admin/feedback/ai?days=${days}&offset=${new Date().getTimezoneOffset()}`

export type UsageTotals = {
  turns: number; answered: number; handoffs: number; failures: number; tokens_in: number; tokens_out: number
  cost: number
  /** Tokens were used by a model that has no price, so `cost` leaves them out. */
  unpriced: boolean
}

export function totals(rows: AiUsageRow[], prices: AiPrice[]): UsageTotals {
  const sum = { turns: 0, answered: 0, handoffs: 0, failures: 0, tokens_in: 0, tokens_out: 0 }
  for (const row of rows) for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += row[key]
  const priced = new Set(prices.map(price => price.model))
  return { ...sum, cost: usageCost(rows, prices), unpriced: rows.some(row => row.tokens_in + row.tokens_out > 0 && !priced.has(row.model)) }
}

/** The report's rows of this period and of the one before, optionally of one product. */
export function periods(report: AiUsageReport, productId: number | null) {
  const rows = productId === null ? report.rows : report.rows.filter(row => row.product_id === productId)
  return { current: rows.filter(row => row.day >= report.from), previous: rows.filter(row => row.day < report.from) }
}

/** Every local day of the period, oldest first (`YYYY-MM-DD`). */
export function periodDays(report: AiUsageReport): string[] {
  const out: string[] = []
  for (let at = Date.parse(`${report.from}T00:00:00Z`); at <= Date.parse(`${report.to}T00:00:00Z`); at += 86_400_000) out.push(new Date(at).toISOString().slice(0, 10))
  return out
}

const number = new Intl.NumberFormat('id-ID')
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 1 })
export const formatNumber = (value: number) => number.format(value)
export const formatCompact = (value: number) => compact.format(value)
/** A share of a total ("12,5%"), or "–" when there is no total. */
export const formatShare = (part: number, total: number) => total ? percent.format(part / total) : '–'
/** US dollars: cents for amounts from a dollar, four decimals below (AI turns cost fractions of a cent). */
export const formatUsd = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: value !== 0 && Math.abs(value) < 1 ? 4 : 2 }).format(value)

const dayLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
/** "4 Des" for a local day `YYYY-MM-DD`. */
export const formatDay = (day: string) => dayLabel.format(new Date(`${day}T00:00:00Z`))
