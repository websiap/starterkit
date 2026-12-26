// Times in the store's time zone (setting `kios.timezone`). Browser-safe.

/** `YYYY-MM-DD` of an instant in a time zone. */
export const dayOf = (at: number, zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)

/** How far the zone is ahead of UTC at an instant (ms). */
function offsetOf(at: number, zone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(at).map((p) => [p.type, Number(p.value)]))
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!) - Math.floor(at / 1000) * 1000
}

/** The first instant of a `YYYY-MM-DD` day in a time zone. */
export function dayStart(day: string, zone: string): number {
  const [y, m, d] = day.split('-').map(Number)
  const utc = Date.UTC(y!, m! - 1, d!)
  return utc - offsetOf(utc, zone)
}

/** An instant as a `datetime-local` value in a time zone, and back (null when it is not one). */
export const toLocalTime = (at: number, zone: string) => new Date(at + offsetOf(at, zone)).toISOString().slice(0, 16)
export function fromLocalTime(value: string, zone: string): number | null {
  const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? Date.parse(`${value.slice(0, 16)}Z`) : NaN
  return Number.isNaN(utc) ? null : utc - offsetOf(utc, zone)
}

/** `17 Des 2026 14.05 WIB`-style text for emails and pages. */
export const formatTime = (at: number, zone: string) =>
  new Intl.DateTimeFormat('id-ID', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(at)

/** `17 Des 2026`. */
export const formatDay = (at: number, zone: string) =>
  new Intl.DateTimeFormat('id-ID', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' }).format(at)

/** A `YYYY-MM-DD` day moved by a number of days. */
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
