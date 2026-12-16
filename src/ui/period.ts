// Date ranges for reports and list filters. Dates are `YYYY-MM-DD` strings (a calendar date, no time zone), computed
// with UTC arithmetic so the result never shifts by a day. Pure; used by PeriodPicker and by server code alike.
import { LOCALE, t } from '@/locale'

export type DateRange = { from: string; to: string }

export const PERIOD_PRESETS = ['today', 'this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_year', 'last_year', 'year_to_date'] as const
export type PeriodPreset = typeof PERIOD_PRESETS[number] | 'custom'

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: t('Hari ini'),
  this_month: t('Bulan ini'),
  last_month: t('Bulan lalu'),
  this_quarter: t('Kuartal ini'),
  last_quarter: t('Kuartal lalu'),
  this_year: t('Tahun ini'),
  last_year: t('Tahun lalu'),
  year_to_date: t('Awal tahun s.d. hari ini'),
  custom: t('Pilih tanggal'),
}

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}
/** First day of the month `offset` months after year/month (month is 1–12, any offset). */
const monthStart = (year: number, month: number, offset = 0) => iso(year, month + offset, 1)
/** Last day of the month `offset` months after year/month. */
const monthEnd = (year: number, month: number, offset = 0) => iso(year, month + offset + 1, 0)

/**
 * The range a preset means on `today`. Years and quarters follow the fiscal year: with `fiscalStartMonth` 7, "this
 * year" on 19 Nov 2026 is 1 Jul 2026 – 30 Jun 2027 and quarters start in Jul, Oct, Jan, Apr.
 */
export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, today: string, fiscalStartMonth = 1): DateRange {
  const [year, month] = today.split('-').map(Number) as [number, number]
  // Months since the start of the fiscal year that contains today (0–11), and that start.
  const intoYear = (month - fiscalStartMonth + 12) % 12
  const yearStartMonth = month - intoYear // may be ≤ 0: Date.UTC rolls into the previous year
  const quarterStartMonth = month - (intoYear % 3)
  switch (preset) {
    case 'today': return { from: today, to: today }
    case 'this_month': return { from: monthStart(year, month), to: monthEnd(year, month) }
    case 'last_month': return { from: monthStart(year, month, -1), to: monthEnd(year, month, -1) }
    case 'this_quarter': return { from: monthStart(year, quarterStartMonth), to: monthEnd(year, quarterStartMonth, 2) }
    case 'last_quarter': return { from: monthStart(year, quarterStartMonth, -3), to: monthEnd(year, quarterStartMonth, -1) }
    case 'this_year': return { from: monthStart(year, yearStartMonth), to: monthEnd(year, yearStartMonth, 11) }
    case 'last_year': return { from: monthStart(year, yearStartMonth, -12), to: monthEnd(year, yearStartMonth, -1) }
    case 'year_to_date': return { from: monthStart(year, yearStartMonth), to: today }
  }
}

/** The preset a range equals on `today`, or 'custom'. */
export function detectPreset(range: DateRange, today: string, fiscalStartMonth = 1): PeriodPreset {
  return PERIOD_PRESETS.find((preset) => {
    const candidate = presetRange(preset, today, fiscalStartMonth)
    return candidate.from === range.from && candidate.to === range.to
  }) ?? 'custom'
}

/** Today's date in a time zone (`Asia/Jakarta`), as `YYYY-MM-DD`. */
export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (type: string) => parts.find((part) => part.type === type)!.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** A range as text in the project's language: "1–30 Nov 2026", "1 Okt – 31 Des 2026", "1 Jul 2025 – 30 Jun 2026". */
export function formatRange({ from, to }: DateRange): string {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number]
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number]
  const month = (m: number) => new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m - 1, 1)))
  if (from === to) return `${fd} ${month(fm)} ${fy}`
  if (fy === ty && fm === tm) return `${fd}–${td} ${month(tm)} ${ty}`
  if (fy === ty) return `${fd} ${month(fm)} – ${td} ${month(tm)} ${ty}`
  return `${fd} ${month(fm)} ${fy} – ${td} ${month(tm)} ${ty}`
}
