// Laporan PO (pure): what the reports of finished and running PO List periods hold. The figures are computed in
// po-results.ts from paid orders.
import type { PoPhase } from './po'
import { addDays } from './report'

/** Laba kotor of the products whose cost is known; `partial` when some paid ones have none ("belum lengkap"). */
export type PoProfit = { value: number; partial: boolean }
/**
 * `qty`: pieces on the lists when they closed, without products the store cancelled. `paid`: in paid orders, not
 * refunded. `revenue`: after discounts, without shipping. `discount`: how far that is below the normal price.
 * `profit` is absent without the permission to see costs.
 */
export type PoFigures = { qty: number; paid: number; refunded: number; revenue: number; discount: number; profit?: PoProfit }
/** The paid share in whole percent, or null when there is nothing to pay. */
export const poShare = ({ qty, paid }: Pick<PoFigures, 'qty' | 'paid'>) => (qty > 0 ? Math.round((paid / qty) * 100) : null)

/** Periods by the store date their list closed on; both days included. */
export type PoReportQuery = { from: string; to: string; group: number | null; product: string | null }
export type PoReportPeriod = { code: string; name: string; closedOn: string; partners: number; payers: number; figures: PoFigures }
export type PoReportPartner = {
  key: string; customer: string | null; name: string; figures: PoFigures
  /** Periods they had a list in, and those paid in full by the period's own deadline (an extension is late). */
  periods: number; onTime: number
  /** Pieces staff took off, over all products; null while the report is for one product. */
  reduced: number | null
  history: { code: string; name: string; qty: number; paid: number; onTime: boolean; revenue: number }[]
}
export type PoReport = {
  query: PoReportQuery; figures: PoFigures
  /** Finished ones, oldest first. */
  periods: PoReportPeriod[]
  /** Not in the figures. */
  running: { code: string; name: string }[]
  partners: PoReportPartner[]
  groups: { id: number; name: string }[]; products: { code: string; name: string }[]
}

export type PoAttention =
  /** A partner wants more than the maximum per partner, while the product still has room. */
  | { kind: 'maximum'; partner: string; product: string; wanted: number; max: number; left: number | null }
  /** A partner left pieces unpaid in this period and in an earlier one. */
  | { kind: 'unpaid'; partner: string; customer: string | null; qty: number; times: number; periods: number }
  /** Pieces nobody paid for. */
  | { kind: 'unsold'; qty: number }
export type PoDay = { day: string; qty: number }
export type PoPeriodReport = {
  period: { code: string; name: string; phase: PoPhase; opensAt: number; closesAt: number; payUntil: string | null; finishedAt: number | null; timeZone: string }
  /** Still running: the figures may change. */
  provisional: boolean
  figures: PoFigures
  /** What the unpaid pieces were expected to bring in; null before the list closed. */
  unpaidValue: number | null
  products: { code: string; name: string; quota: number | null; wanted: number; cancelled: boolean; figures: PoFigures }[]
  groups: { name: string; figures: PoFigures }[]
  /** Pieces per store day; `late`: paid after the period's deadline. */
  filled: PoDay[]; paid: PoDay[]; late: number
  attention: PoAttention[]
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
/** The last year up to `today` unless given; null when wrong. */
export function parsePoReport(params: URLSearchParams, today: string): PoReportQuery | null {
  const to = params.get('to') || today
  if (!isDay(to)) return null
  const from = params.get('from') || addDays(to, -365), group = params.get('group') || null, product = params.get('product') || null
  if (!isDay(from) || from > to || (group !== null && !/^\d{1,15}$/.test(group)) || (product !== null && product.length > 40)) return null
  return { from, to, group: group === null ? null : Number(group), product }
}
