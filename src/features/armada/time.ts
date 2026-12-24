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

// Texts for people, in the office's zone

const parts = (ms: number, timeZone: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('id-ID', { timeZone, ...options }).format(ms)
/** `09.00` */
export const clockText = (ms: number, timeZone: string) => wallOf(ms, timeZone).slice(11).replace(':', '.')
/** `Rab, 10 Mar 2027` */
export const dayText = (ms: number, timeZone: string) => parts(ms, timeZone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
export const momentText = (ms: number, timeZone: string) => `${dayText(ms, timeZone)}, ${clockText(ms, timeZone)}`
/** `Rab, 10 Mar 2027, 09.00–12.00`, or both days when it ends on another one. An end at 00.00 belongs to the day before as 24.00. */
export function rangeText(start: number, end: number, timeZone: string): string {
  const midnight = clockText(end, timeZone) === '00.00' && end > start
  const last = midnight ? end - 1 : end, until = midnight ? '24.00' : clockText(end, timeZone)
  return dayOf(start, timeZone) === dayOf(last, timeZone)
    ? `${momentText(start, timeZone)}–${until}`
    : `${momentText(start, timeZone)} – ${dayText(last, timeZone)}, ${until}`
}
/** `1 hari 2 jam 30 menit` */
export function durationText(ms: number): string {
  const minutes = Math.round(ms / MINUTE)
  const pieces = [[Math.floor(minutes / 1440), 'hari'], [Math.floor(minutes / 60) % 24, 'jam'], [minutes % 60, 'menit']] as const
  return pieces.filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`).join(' ') || '0 menit'
}

/** Moves a wall-clock time by `ms`. The office's zones have no daylight saving, so clock time and real time run alike. */
export const addWall = (wall: string, ms: number) => new Date(Date.parse(`${wall}:00Z`) + ms).toISOString().slice(0, 16)
/** The next full hour on the office's clock: 08.10 → 09.00. */
export const nextHour = (now: number, timeZone: string) => addWall(`${wallOf(now, timeZone).slice(0, 13)}:00`, HOUR)
