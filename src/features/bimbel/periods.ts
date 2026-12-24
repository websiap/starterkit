import { MONTH_NAMES, rupiah } from './contract'
import { addDays } from './time'

// What a fee asks for in a month (SPEC 6.3): keys, due dates, amounts. Pure: the server issues from it and the browser
// previews the same schedule. A key comes from the calendar and the plan, never from counting lines that exist, so a
// voided invoice or a leave cannot shift, repeat or prolong a plan. Months are `YYYY-MM`, dates `YYYY-MM-DD`.

/** `dueDay` null: the day of the start date. `periods` null: no end. */
export type RecurringParams = { interval: number; periods: number | null; dueDay: number | null; prorate: boolean }
export type InstallmentParams = { dp: number; count: number; interval: number; dueDay: number | null }
/** A session package. `expiresDays` counts from the day it is settled, null: it never expires. `absentUses`: `alpa` takes a session too. */
export type CreditParams = { sessions: number; expiresDays: number | null; absentUses: boolean }
/** Per visit, billed after the month. `absentCounts`: `alpa` is billed too. */
export type UsageParams = { absentCounts: boolean; dueAfterDays: number }
export type Plan =
  | { planType: 'one_time'; params: Record<string, never> }
  | { planType: 'recurring'; params: RecurringParams }
  | { planType: 'installment'; params: InstallmentParams }
  | { planType: 'credit'; params: CreditParams }
  | { planType: 'usage'; params: UsageParams }
export type PlanType = Plan['planType']

/** A discount copied onto a fee, for the months `validFrom` to `validTo` (null: no end). */
export type FeeDiscount = { kind: 'percent' | 'fixed'; value: number; validFrom: string; validTo: string | null }
/** A fee with its copied price. From month `nextFrom` on, a recurring fee costs `nextAmount` (`Terapkan harga baru`). */
export type Fee = Plan & { name: string; amount: number | null; nextAmount?: number | null; nextFrom?: string | null; discounts?: FeeDiscount[] }
/** One thing a fee asks for: `amount` less `discount`. `amount` is null while the fee has no price. `sessions`: what a package grants. */
export type Period = { key: string; dueOn: string; amount: number | null; discount: number; description: string; sessions?: number; /** How many of something `amount` is for, when not one. */ qty?: number }
type FullPeriod = Omit<Period, 'discount'>

const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
export const monthKey = (date: string) => date.slice(0, 7)
export function addMonths(month: string, count: number): string {
  const moved = index(month) + count
  return `${String(Math.floor(moved / 12)).padStart(4, '0')}-${String((moved % 12) + 1).padStart(2, '0')}`
}
export const monthLabel = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7))]} ${month.slice(0, 4)}`
const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()

/** Day `day` of a month, or its last day when it has no such day (31 → 28 February). */
export const dueIn = (month: string, day: number) => `${month}-${String(Math.min(day, daysIn(month))).padStart(2, '0')}`

/** The price of a fee for the month a period starts in. */
export const priceIn = (fee: Pick<Fee, 'amount' | 'nextAmount' | 'nextFrom'>, month: string): number | null =>
  fee.nextFrom && fee.nextAmount != null && month >= fee.nextFrom ? fee.nextAmount : fee.amount

function recurring(fee: Fee, params: RecurringParams, startOn: string, month: string, rounding: number): FullPeriod[] {
  const passed = index(month) - index(startOn)
  if (passed % params.interval !== 0 || (params.periods !== null && passed / params.interval >= params.periods)) return []
  const until = params.interval > 1 ? ` – ${monthLabel(addMonths(month, params.interval - 1))}` : ''
  let amount = priceIn(fee, month)
  let description = `${fee.name} ${monthLabel(month)}${until}`
  const startDay = Number(startOn.slice(8))
  if (passed === 0 && params.prorate && startDay > 1) {
    const days = Array.from({ length: params.interval }, (_, i) => daysIn(addMonths(month, i))).reduce((sum, n) => sum + n, 0)
    const left = days - startDay + 1
    if (amount !== null) amount = Math.floor((amount * left) / (days * rounding)) * rounding
    description += ` (prorata ${left}/${days} hari)`
  }
  return [{ key: month, dueOn: dueIn(month, params.dueDay ?? startDay), amount, description }]
}

function installments(fee: Fee, params: InstallmentParams, startOn: string, month: string, rounding: number): FullPeriod[] {
  const passed = index(month) - index(startOn)
  const result: FullPeriod[] = []
  const dp = fee.amount === null ? 0 : Math.min(params.dp, fee.amount)
  if (params.dp > 0 && passed === 0) result.push({ key: 'dp', dueOn: startOn, amount: fee.amount === null ? null : dp, description: `${fee.name}, DP` })
  if (passed % params.interval !== 0) return result
  const n = passed / params.interval + (params.dp > 0 ? 0 : 1)
  if (n < 1 || n > params.count) return result
  const rest = (fee.amount ?? 0) - dp
  const part = Math.floor(rest / (params.count * rounding)) * rounding
  result.push({
    key: `cicil-${n}`, dueOn: dueIn(month, params.dueDay ?? Number(startOn.slice(8))),
    amount: fee.amount === null ? null : n === params.count ? rest - part * (params.count - 1) : part,
    description: `${fee.name}, cicilan ${n} dari ${params.count}`,
  })
  return result
}

/** What a fee that started on `startOn` asks for in `month`. `rounding` is the setting `bimbel.rounding`. */
export function periodsIn(fee: Fee, startOn: string, month: string, rounding: number): Period[] {
  if (month < monthKey(startOn)) return []
  if (fee.planType === 'one_time') return month === monthKey(startOn) ? [{ key: 'once', dueOn: startOn, amount: fee.amount, discount: 0, description: fee.name }] : []
  // Only the first package comes by itself; the next ones are ordered (`Isi ulang paket`).
  if (fee.planType === 'credit') return month === monthKey(startOn) ? [packPeriod(fee, 1, startOn)] : []
  // Visits are billed from what was recorded (`visitPeriod`).
  if (fee.planType === 'usage') return []
  const periods = fee.planType === 'recurring' ? recurring(fee, fee.params, startOn, month, rounding) : installments(fee, fee.params, startOn, month, rounding)
  return periods.map(period => ({ ...period, discount: discountIn(fee.discounts ?? [], month, period.amount ?? 0) }))
}

/** The `number`th package of a fee, ordered on a day. */
export const packPeriod = (fee: Extract<Fee, { planType: 'credit' }>, number: number, on: string): Period => ({
  key: `topup-${number}`, dueOn: on, amount: fee.amount, discount: discountIn(fee.discounts ?? [], monthKey(on), fee.amount ?? 0),
  description: number === 1 ? fee.name : `${fee.name}, ke-${number}`, sessions: fee.params.sessions,
})

/**
 * One line for visits not billed yet: `visits` counts them by month, newest first, none after month `closed`. When that
 * month was billed before, this is its `number`th line, and only percents come off: a fixed discount is once a month.
 */
export function visitPeriod(fee: Extract<Fee, { planType: 'usage' }>, closed: string, visits: [month: string, count: number][], number: number, issuedOn: string): Period {
  const qty = visits.reduce((sum, [, count]) => sum + count, 0)
  const amount = fee.amount === null ? null : fee.amount * qty
  const name = (month: string) => month.slice(0, 4) === closed.slice(0, 4) ? MONTH_NAMES[Number(month.slice(5))]! : monthLabel(month)
  // A description holds 200 characters: beyond two months the rest is one number.
  const older = visits.slice(2).reduce((sum, [, count]) => sum + count, 0)
  return {
    key: number === 1 ? closed : `${closed}#${number}`, dueOn: addDays(issuedOn, fee.params.dueAfterDays), amount, qty,
    discount: discountIn((fee.discounts ?? []).filter(item => number === 1 || item.kind === 'percent'), closed, amount ?? 0),
    description: `${fee.name}: ${[...visits.slice(0, 2).map(([month, count]) => `${count} kunjungan ${name(month)}`), ...(older ? [`${older} kunjungan sebelum ${name(visits[1]![0])}`] : [])].join(', ')}`,
  }
}

/** What the discounts valid in `month` take off `amount` (SPEC 6.9): percents added and rounded down, then the fixed ones. */
export function discountIn(discounts: FeeDiscount[], month: string, amount: number): number {
  const sum = (kind: FeeDiscount['kind']) => discounts.filter(item => item.kind === kind && item.validFrom <= month && (item.validTo === null || item.validTo >= month)).reduce((total, item) => total + item.value, 0)
  return Math.min(amount, Math.floor((amount * Math.min(100, sum('percent'))) / 100) + sum('fixed'))
}

/** The first `count` periods of a fee, for a preview. */
export function schedule(fee: Fee, startOn: string, rounding: number, count: number): Period[] {
  const result: Period[] = []
  // The longest gap between two periods is 12 months.
  for (let passed = 0; passed <= count * 12 && result.length < count; passed++) result.push(...periodsIn(fee, startOn, addMonths(monthKey(startOn), passed), rounding))
  return result.slice(0, count)
}

/** The first day of a recurring period: the start date in the month a fee starts in. */
export const firstDay = (month: string, startOn: string) => month === monthKey(startOn) ? startOn : `${month}-01`
/** Whether the recurring period that starts in `month` falls in a leave and is skipped (SPEC 6.10). `generateFor` asks the same in SQL. */
export const onLeave = (pauses: { fromOn: string; toOn: string | null }[], month: string, startOn: string) =>
  pauses.some(pause => pause.fromOn <= firstDay(month, startOn) && (pause.toOn === null || pause.toOn >= firstDay(month, startOn)))

/** The next `count` periods of a fee from `month` on, without those an invoice line already holds or a leave skips: what a new discount changes. */
export function upcoming(fee: Fee, startOn: string, month: string, rounding: number, count: number, held: string[], pauses: { fromOn: string; toOn: string | null }[] = []): Period[] {
  const from = month < monthKey(startOn) ? monthKey(startOn) : month
  if (fee.planType === 'credit') return [packPeriod(fee, 1 + Math.max(0, ...held.map(key => Number(key.slice(6)))), `${from}-01`)]
  // An example: how many visits there will be is not known.
  if (fee.planType === 'usage') return [visitPeriod(fee, from, [[from, 8]], 1, `${addMonths(from, 1)}-01`)]
  const result: Period[] = []
  for (let passed = 0; passed <= count * 12 && result.length < count; passed++) result.push(...periodsIn(fee, startOn, addMonths(from, passed), rounding).filter(period => !held.includes(period.key) && !(fee.planType === 'recurring' && onLeave(pauses, period.key, startOn))))
  return result.slice(0, count)
}

/** The months an enrollment is billed for at once: from its start to this month, and the start month even when it is ahead. */
export function firstMonths(startOn: string, today: string): string[] {
  const start = monthKey(startOn)
  return Array.from({ length: Math.max(0, index(today) - index(start)) + 1 }, (_, i) => addMonths(start, i))
}

/** Paid at registration (SPEC 4.1), and the order a payment fills the lines of an invoice in: one-time fees, then the DP, then a package. */
export const payRank = (key: string | null) => key === 'once' ? 0 : key === 'dp' ? 1 : key?.startsWith('topup-') ? 2 : 3
export const isUpfront = (key: string | null) => payRank(key) < 3

/** A period on its way to an invoice: a due date already passed becomes the issue date. */
export type Draft = Period & { amount: number }
export const draft = (period: Period & { amount: number }, issuedOn: string): Draft => ({ ...period, dueOn: period.dueOn < issuedOn ? issuedOn : period.dueOn })

/** Spreads the one-off registration discount over the one-time lines, in their order. Returns what did not fit. */
export function spreadDiscount(drafts: Draft[], discount: number): number {
  let left = discount
  for (const line of drafts) {
    if (line.key !== 'once') continue
    line.discount = Math.min(left, line.amount)
    left -= line.discount
  }
  return left
}

/** One group per due date, earliest first: each becomes one invoice (SPEC 6.4). */
export function groupByDue<T extends { dueOn: string }>(drafts: T[]): { dueOn: string; lines: T[] }[] {
  return [...new Set(drafts.map(line => line.dueOn))].sort().map(dueOn => ({ dueOn, lines: drafts.filter(line => line.dueOn === dueOn) }))
}

const dueText = (day: number | null) => day === null ? 'tanggal mulai' : day === 31 ? 'akhir bulan' : `tanggal ${day}`
const everyText = (interval: number) => interval === 1 ? 'tiap bulan' : `tiap ${interval} bulan`

/** A plan in one line, for the pages. */
export function planText(plan: Plan): string {
  if (plan.planType === 'one_time') return 'Sekali, saat mulai'
  if (plan.planType === 'credit') return `Paket ${plan.params.sessions} sesi, ${plan.params.expiresDays ? `berlaku ${plan.params.expiresDays} hari sejak lunas` : 'tanpa batas waktu'}${plan.params.absentUses ? ', alpa memakai sesi' : ''}`
  if (plan.planType === 'usage') return `Per kedatangan, ditagih awal bulan berikutnya, jatuh tempo ${plan.params.dueAfterDays} hari${plan.params.absentCounts ? ', alpa ikut dihitung' : ''}`
  const { interval, dueDay } = plan.params
  if (plan.planType === 'recurring') return `Berkala ${everyText(interval)}${plan.params.periods ? `, ${plan.params.periods} kali` : ''}, jatuh tempo ${dueText(dueDay)}${plan.params.prorate ? ', prorata di awal' : ''}`
  return `Cicilan: ${plan.params.dp ? `DP ${rupiah(plan.params.dp)} + ` : ''}${plan.params.count} kali ${everyText(interval)}, jatuh tempo ${dueText(dueDay)}`
}
