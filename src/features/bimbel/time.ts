// Business-timezone dates (setting `bimbel.timezone`). Pure; used by the server and the browser.

/** Today's date `YYYY-MM-DD` in `timeZone`. */
export function localDate(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const pick = (type: string) => parts.find(part => part.type === type)!.value
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

/** Minutes after midnight in `timeZone`. */
export function localMinutes(timeZone: string, now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  return Number(parts.find(part => part.type === 'hour')!.value) * 60 + Number(parts.find(part => part.type === 'minute')!.value)
}

/** The `YYYY-MM-DD` date of an instant (ISO UTC) in `timeZone`. */
export const dateOfInstant = (iso: string, timeZone: string) => localDate(timeZone, new Date(iso))

export const yearOf = (date: string) => Number(date.slice(0, 4))
export const monthOf = (date: string) => Number(date.slice(5, 7))
export const firstOfMonth = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`

/** Monday = 1 … Sunday = 7. */
export function weekdayOf(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  return day === 0 ? 7 : day
}

/** School year of a date: from July, `2026/2027`; before, `2025/2026`. */
export function schoolYearOf(date: string): string {
  const year = yearOf(date)
  const start = monthOf(date) >= 7 ? year : year - 1
  return `${start}/${start + 1}`
}

/** Shifts a `YYYY-MM-DD` date by `days`. */
export function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`)
  moved.setUTCDate(moved.getUTCDate() + days)
  return moved.toISOString().slice(0, 10)
}
