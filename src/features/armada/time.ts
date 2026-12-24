// The office's clock and calendar (docs/armada/SPEC.md 4). Instants are milliseconds since the epoch, or UTC ISO text in
// the database; days are `YYYY-MM-DD` and wall-clock times `YYYY-MM-DDTHH:MM`, both in the office's zone. Pure: used by
// the server and the browser. `zonedInstant` follows usecase/bimbel (time.ts).

export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB, Indonesia barat (Jakarta)', short: 'WIB' },
  { value: 'Asia/Makassar', label: 'WITA, Indonesia tengah (Makassar)', short: 'WITA' },
  { value: 'Asia/Jayapura', label: 'WIT, Indonesia timur (Jayapura)', short: 'WIT' },
] as const
export const DEFAULT_TIMEZONE = 'Asia/Jakarta'
export const zoneShort = (timeZone: string) => TIMEZONES.find((zone) => zone.value === timeZone)?.short ?? timeZone

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const iso = (ms: number) => new Date(ms).toISOString()
export const floorMinute = (ms: number) => Math.floor(ms / MINUTE) * MINUTE

/** The wall clock in `timeZone` at the instant `ms`: `2027-03-10T09:00`. */
export function wallOf(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms)
  const pick = (type: string) => parts.find((part) => part.type === type)!.value
  return `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}`
}
export const dayOf = (ms: number, timeZone: string) => wallOf(ms, timeZone).slice(0, 10)

export const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const ms = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value
}
export const isMonth = (value: unknown): value is string => typeof value === 'string' && isDay(`${value}-01`)

/** The instant at which the wall clock in `timeZone` reads `wall`, or null when `wall` is not a real date and time. */
export function instantOf(wall: unknown, timeZone: string): number | null {
  if (typeof wall !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(wall) || !isDay(wall.slice(0, 10))) return null
  const reads = (ms: number) => Date.parse(`${wallOf(ms, timeZone)}:00Z`)
  const wanted = Date.parse(`${wall}:00Z`)
  const first = wanted - (reads(wanted) - wanted)
  return wanted - (reads(first) - first)
}
export const dayStart = (day: string, timeZone: string) => instantOf(`${day}T00:00`, timeZone)!

export const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10)
export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7)
}

/** `[start, end)` of a month in the office's zone. */
export const monthRange = (month: string, timeZone: string) => ({ start: dayStart(`${month}-01`, timeZone), end: dayStart(`${addMonths(month, 1)}-01`, timeZone) })
