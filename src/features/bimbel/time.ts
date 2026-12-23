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

/** Days from one date to a later one. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** Milliseconds `timeZone` is ahead of UTC at the instant `at`. */
function offsetMs(timeZone: string, at: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at))
  const pick = (type: string) => Number(parts.find(part => part.type === type)!.value)
  return Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second')) - Math.floor(at / 1000) * 1000
}

/** The instant (ms since epoch) at which the wall clock in `timeZone` reads `date` and `minutes` after midnight. */
export function zonedInstant(timeZone: string, date: string, minutes: number): number {
  const wall = Date.UTC(yearOf(date), monthOf(date) - 1, Number(date.slice(8, 10)), 0, minutes)
  const first = wall - offsetMs(timeZone, wall)
  return wall - offsetMs(timeZone, first)
}

/** `YYYY-MM-DD` of day `day` in the month after `date`'s. */
export function sameDayNextMonth(date: string, day: number): string {
  const year = yearOf(date); const month = monthOf(date)
  return firstOfMonth(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1).slice(0, 8) + String(day).padStart(2, '0')
}
