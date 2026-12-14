// Dates, durations, and links, in Indonesian.
const day = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
const full = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const two = (value: number) => String(value).padStart(2, '0')

export const now = () => Math.floor(Date.now() / 1000)
/** `2026-12-14` of a local time. */
export const localDate = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
/** `08:30` of a local time. */
export const clock = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`
export const longDate = (seconds: number) => day.format(seconds * 1000)
export const fullDate = (seconds: number) => full.format(seconds * 1000)
/** `08:30` today, else `13 Des, 08:30`. */
export const when = (seconds: number) => {
  const date = new Date(seconds * 1000)
  return localDate(date) === localDate(new Date()) ? clock(date) : `${short.format(date)}, ${clock(date)}`
}
export const dateTime = (seconds: number) => `${full.format(seconds * 1000)}, ${clock(new Date(seconds * 1000))}`
/** The value of a `datetime-local` input, and back (null when it is empty). */
export const toInput = (seconds: number) => { const date = new Date(seconds * 1000); return `${localDate(date)}T${clock(date)}` }
export const fromInput = (value: string) => { const time = new Date(value).getTime(); return Number.isNaN(time) ? null : Math.floor(time / 1000) }

export function duration(seconds: number): string {
  const minutes = Math.max(0, Math.floor(seconds / 60))
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60
  if (days) return hours ? `${days} hari ${hours} jam` : `${days} hari`
  return hours ? (rest ? `${hours} jam ${rest} mnt` : `${hours} jam`) : `${rest} mnt`
}
/** When a shift was due to end: the first time of day `ends` after it started. */
export function dueAt(shift: { started_at: number; starts: string; ends: string }): number {
  const date = new Date(shift.started_at * 1000)
  date.setHours(Number(shift.ends.slice(0, 2)), Number(shift.ends.slice(3)), 0, 0)
  if (date.getTime() <= shift.started_at * 1000) date.setDate(date.getDate() + 1)
  // A slot of a whole day, started a little early: its end is tomorrow's, not the one minutes away.
  if (shift.starts === shift.ends && date.getTime() - shift.started_at * 1000 < 12 * 3_600_000) date.setDate(date.getDate() + 1)
  return Math.floor(date.getTime() / 1000)
}
export const mapLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`
/** Epoch seconds at which the viewer's local day `date` (`2026-12-14`) starts, or the day after it. */
export const dayStart = (date: string, offset = 0) => {
  const [year, month, dayOfMonth] = date.split('-').map(Number)
  return Math.floor(new Date(year!, month! - 1, dayOfMonth! + offset).getTime() / 1000)
}
