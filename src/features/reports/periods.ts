// Report periods and the columns a comparison adds (F6). Pure: shared by browser and server. Dates are `YYYY-MM-DD`.

export type Period = { from: string; to: string }
export type Comparison = 'none' | 'previous' | 'last_year' | 'monthly'
export const COMPARISONS: readonly Comparison[] = ['none', 'previous', 'last_year', 'monthly']

const DAY = 86_400_000
const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`)
const fromTime = (time: number) => new Date(time).toISOString().slice(0, 10)
const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const pad = (value: number) => String(value).padStart(2, '0')

export const addDays = (date: string, days: number) => fromTime(toTime(date) + days * DAY)
const daysBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY)

/** `months` later (or earlier when negative); a day that the month lacks becomes its last day (31 Mar − 1 month = 28 Feb). */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  const index = year * 12 + (month - 1) + months
  const targetYear = Math.floor(index / 12)
  const targetMonth = (index % 12 + 12) % 12 + 1
  return `${String(targetYear).padStart(4, '0')}-${pad(targetMonth)}-${pad(Math.min(day, lastDayOfMonth(targetYear, targetMonth)))}`
}

export const endOfMonth = (date: string) => addDays(addMonths(`${date.slice(0, 7)}-01`, 1), -1)

/** The first day of the fiscal year that holds `date`, the year starting in month `fiscalStartMonth`. */
export function fiscalYearStart(date: string, fiscalStartMonth: number): string {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  return `${String(month >= fiscalStartMonth ? year : year - 1).padStart(4, '0')}-${pad(fiscalStartMonth)}-01`
}

/** A period that starts on the 1st and ends on the last day of a month, as the number of months it spans (else null). */
function wholeMonths({ from, to }: Period): number | null {
  if (from.slice(8) !== '01' || to !== endOfMonth(to)) return null
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1
}

/**
 * The period right before: whole months shift back by as many months (March → February, Q2 → Q1); anything else by as
 * many days as it has.
 */
export function previousPeriod(period: Period): Period {
  const months = wholeMonths(period)
  if (months !== null) return { from: addMonths(period.from, -months), to: endOfMonth(addMonths(period.to, -months)) }
  const days = daysBetween(period.from, period.to) + 1
  return { from: addDays(period.from, -days), to: addDays(period.from, -1) }
}

/** The same dates a year earlier (29 Feb becomes 28 Feb). */
export const sameLastYear = (period: Period): Period => ({ from: addMonths(period.from, -12), to: addMonths(period.to, -12) })

/** The twelve months of the fiscal year that holds `to`, each from its 1st to its last day. */
export function monthlyPeriods(to: string, fiscalStartMonth: number): Period[] {
  const start = fiscalYearStart(to, fiscalStartMonth)
  return Array.from({ length: 12 }, (_, index) => {
    const from = addMonths(start, index)
    return { from, to: endOfMonth(from) }
  })
}

/** The columns of a report: the period itself, then the comparison (the twelve months replace it in monthly mode). */
export function columnsFor(period: Period, comparison: Comparison, fiscalStartMonth: number): Period[] {
  switch (comparison) {
    case 'previous': return [period, previousPeriod(period)]
    case 'last_year': return [period, sameLastYear(period)]
    case 'monthly': return monthlyPeriods(period.to, fiscalStartMonth)
    default: return [period]
  }
}

/** `?compare=` of a report, `none` when it is missing or unknown. */
export const parseComparison = (value: string | null): Comparison => COMPARISONS.find((comparison) => comparison === value) ?? 'none'
