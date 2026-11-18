// Dates and times in Indonesian, in the company's time zone.
export const dateFormat = (timeZone: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone })
export const dateTimeFormat = (timeZone: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })

const relative = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })

/** "3 menit yang lalu", "kemarin", "dalam 5 hari". */
export function relativeTime(at: number, now = Date.now()) {
  const seconds = Math.round((at - now) / 1000)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  return 'baru saja'
}

/** "Selamat pagi" … by the hour in the company's time zone. */
export function greeting(timeZone: string, now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))
  return hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 18 ? 'Selamat sore' : 'Selamat malam'
}

// ---- Wall-clock times in the company's time zone (date inputs, day groups) ----

const partsFormat = new Map<string, Intl.DateTimeFormat>()
function wallClock(at: number, timeZone: string) {
  let format = partsFormat.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    partsFormat.set(timeZone, format)
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(at)).map(part => [part.type, part.value]))
  return { year: +parts.year!, month: +parts.month!, day: +parts.day!, hour: +parts.hour!, minute: +parts.minute!, second: +parts.second! }
}

const pad = (value: number) => String(value).padStart(2, '0')

/** `YYYY-MM-DD` of `at` in `timeZone`. */
export function dayKey(at: number, timeZone: string) {
  const { year, month, day } = wallClock(at, timeZone)
  return `${year}-${pad(month)}-${pad(day)}`
}

/** The value of an `<input type="datetime-local">` showing `at` in `timeZone`. */
export function toInputValue(at: number | null, timeZone: string) {
  if (at === null) return ''
  const { year, month, day, hour, minute } = wallClock(at, timeZone)
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`
}

/** The time of a wall clock (`YYYY-MM-DDTHH:mm`, or a day `YYYY-MM-DD` at `hour`) in `timeZone`; null when empty or invalid. */
export function fromInputValue(value: string, timeZone: string, hour = 17): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value)
  if (!match) return null
  const [, y, mo, d, h, mi] = match
  const asUtc = Date.UTC(+y!, +mo! - 1, +d!, h === undefined ? hour : +h, mi === undefined ? 0 : +mi)
  // Shift by the zone's offset at that moment (twice, for the rare zone whose offset changes in between).
  let at = asUtc
  for (let round = 0; round < 2; round++) {
    const wall = wallClock(at, timeZone)
    at = asUtc - (Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - at)
  }
  return at
}

/** Midnight that starts the day `key` (`YYYY-MM-DD`) in `timeZone`. */
export const dayStart = (key: string, timeZone: string) => fromInputValue(`${key}T00:00`, timeZone)!

/** `key` moved by `days`. */
export function addDays(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(Date.UTC(y!, m! - 1, d! + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** Monday 0 … Sunday 6 of a day key. */
export function weekday(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return (new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay() + 6) % 7
}

export type DueState = 'overdue' | 'today' | 'soon' | 'later' | 'none'

/** Where a due date stands for an open card: overdue, today, within 3 days, later, or none. */
export function dueState(dueAt: number | null, timeZone: string, now = Date.now()): DueState {
  if (dueAt === null) return 'none'
  if (dueAt < now) return 'overdue'
  const today = dayKey(now, timeZone)
  const day = dayKey(dueAt, timeZone)
  if (day === today) return 'today'
  return day <= addDays(today, 3) ? 'soon' : 'later'
}

/** "Hari ini 17.00", "Besok", "20 Nov", "20 Nov 2027". */
export function shortDue(at: number, timeZone: string, now = Date.now()) {
  const today = dayKey(now, timeZone)
  const day = dayKey(at, timeZone)
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone }).format(at)
  if (day === today) return `Hari ini ${time}`
  if (day === addDays(today, 1)) return `Besok ${time}`
  if (day === addDays(today, -1)) return 'Kemarin'
  const sameYear = day.slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone }).format(at)
}

/** "12 KB", "3,4 MB". */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`
}
