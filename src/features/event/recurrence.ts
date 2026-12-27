// Recurring schedules: the rule an organizer sets on a recurring event, the dates it produces, the sentence that
// describes it, and how regenerating a schedule changes the dates an event already has. Pure: shared by the Durable
// Object and the browser (the rule sheet previews the dates it will create).

export const TIMEZONES = {
  'Asia/Jakarta': { label: 'WIB', offset: 7 },
  'Asia/Makassar': { label: 'WITA', offset: 8 },
  'Asia/Jayapura': { label: 'WIT', offset: 9 },
} as const
export type Timezone = keyof typeof TIMEZONES
export const isTimezone = (value: unknown): value is Timezone => typeof value === 'string' && Object.hasOwn(TIMEZONES, value)

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Weekday = (typeof WEEKDAYS)[number]
export const WEEKDAY_LABELS: Record<Weekday, string> = { mon: 'Senin', tue: 'Selasa', wed: 'Rabu', thu: 'Kamis', fri: 'Jumat', sat: 'Sabtu', sun: 'Minggu' }

/** The most dates one rule may produce; a longer schedule is cut there (the sheet says so). */
export const MAX_DATES = 400
/** How far a rule may reach from its start, whatever its `until`. */
const MAX_DAYS = 3 * 366

export type SessionTime = { time: string; duration_minutes: number; label?: string }

export type RecurrenceRule = {
  frequency: 'daily' | 'weekly' | 'monthly'
  /** Every N days, weeks, or months. */
  interval: number
  /** Weekly only: the days of the week. */
  days_of_week?: Weekday[]
  /** Monthly only: on dates of the month (a month without the 31st skips it), or on the Nth (or last, -1) weekday. */
  monthly?: { by: 'day_of_month'; days: number[] } | { by: 'week_position'; position: 1 | 2 | 3 | 4 | -1; day: Weekday }
  /** One or more sessions per day, in the event's time zone. */
  times: SessionTime[]
  /** First day (YYYY-MM-DD, event time zone). */
  start: string
  /** Last day, inclusive; or `count`, the number of dates (sessions) to create. Exactly one of them. */
  until?: string
  count?: number
  excluded_dates: string[]
  default_capacity: number | null
}

/** A date as the rule produces it: UTC ISO instants. */
export type GeneratedDate = { starts_at: string; ends_at: string; label: string | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY_MS = 86_400_000

/** A YYYY-MM-DD day as a UTC midnight timestamp, or NaN when it is not a real date. */
export function dayValue(day: string): number {
  if (!DAY.test(day)) return NaN
  const value = Date.parse(`${day}T00:00:00Z`)
  return Number.isNaN(value) || new Date(value).toISOString().slice(0, 10) !== day ? NaN : value
}
const dayString = (value: number) => new Date(value).toISOString().slice(0, 10)
/** 0 = Monday … 6 = Sunday. */
const weekdayIndex = (value: number) => (new Date(value).getUTCDay() + 6) % 7

/** A local date and time in an Indonesian time zone (no daylight saving) as a UTC ISO instant. */
export function toUtc(day: string, time: string, timezone: Timezone): string {
  const [hours, minutes] = time.split(':').map(Number) as [number, number]
  return new Date(dayValue(day) + ((hours - TIMEZONES[timezone].offset) * 60 + minutes) * 60_000).toISOString()
}

/** A UTC ISO instant as the local day and time in the time zone. */
export function fromUtc(instant: string, timezone: Timezone): { day: string; time: string } {
  const local = new Date(Date.parse(instant) + TIMEZONES[timezone].offset * 3_600_000).toISOString()
  return { day: local.slice(0, 10), time: local.slice(11, 16) }
}

function matches(rule: RecurrenceRule, start: number, value: number): boolean {
  const date = new Date(value)
  if (rule.frequency === 'daily') return Math.round((value - start) / DAY_MS) % rule.interval === 0
  if (rule.frequency === 'weekly') {
    const weekStart = (v: number) => v - weekdayIndex(v) * DAY_MS
    const weeks = Math.round((weekStart(value) - weekStart(start)) / (7 * DAY_MS))
    return weeks % rule.interval === 0 && (rule.days_of_week ?? []).includes(WEEKDAYS[weekdayIndex(value)]!)
  }
  const first = new Date(start)
  const months = (date.getUTCFullYear() - first.getUTCFullYear()) * 12 + date.getUTCMonth() - first.getUTCMonth()
  if (months % rule.interval !== 0 || !rule.monthly) return false
  if (rule.monthly.by === 'day_of_month') return rule.monthly.days.includes(date.getUTCDate())
  if (WEEKDAYS[weekdayIndex(value)] !== rule.monthly.day) return false
  const daysInMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  return rule.monthly.position === -1
    ? date.getUTCDate() + 7 > daysInMonth
    : Math.ceil(date.getUTCDate() / 7) === rule.monthly.position
}

/** The dates a valid rule produces, in order, at most MAX_DATES. `truncated` says the rule wanted more. */
export function generateDates(rule: RecurrenceRule, timezone: Timezone): { dates: GeneratedDate[]; truncated: boolean } {
  const start = dayValue(rule.start)
  const last = Math.min(rule.until ? dayValue(rule.until) : Infinity, start + MAX_DAYS * DAY_MS)
  const limit = Math.min(rule.count ?? MAX_DATES, MAX_DATES)
  const excluded = new Set(rule.excluded_dates)
  const times = [...rule.times].sort((a, b) => a.time.localeCompare(b.time))
  const dates: GeneratedDate[] = []
  for (let value = start; value <= last; value += DAY_MS) {
    const day = dayString(value)
    if (excluded.has(day) || !matches(rule, start, value)) continue
    for (const session of times) {
      // `count` is at most MAX_DATES, so reaching it is the rule's own end; without `count` the cap cut the schedule.
      if (dates.length === limit) return { dates, truncated: rule.count === undefined }
      const starts_at = toUtc(day, session.time, timezone)
      dates.push({ starts_at, ends_at: new Date(Date.parse(starts_at) + session.duration_minutes * 60_000).toISOString(), label: session.label?.trim() || null })
    }
  }
  return { dates, truncated: false }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max

/** Validates an untrusted rule. Returns null when anything is missing, out of range, or contradictory. */
export function parseRule(value: unknown): RecurrenceRule | null {
  if (!isRecord(value)) return null
  const { frequency, interval, days_of_week, monthly, times, start, until, count, excluded_dates, default_capacity } = value
  if (frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly') return null
  if (!isInt(interval, 1, 99)) return null
  if (typeof start !== 'string' || Number.isNaN(dayValue(start))) return null
  if ((until === undefined || until === null) === (count === undefined || count === null)) return null
  if (until !== undefined && until !== null && (typeof until !== 'string' || !(dayValue(until) >= dayValue(start)))) return null
  if (count !== undefined && count !== null && !isInt(count, 1, MAX_DATES)) return null
  if (!Array.isArray(times) || times.length < 1 || times.length > 10) return null
  const sessions: SessionTime[] = []
  for (const session of times) {
    if (!isRecord(session) || typeof session.time !== 'string' || !TIME.test(session.time) || !isInt(session.duration_minutes, 1, 24 * 60 * 7)) return null
    if (session.label !== undefined && session.label !== null && (typeof session.label !== 'string' || session.label.length > 60)) return null
    sessions.push({ time: session.time, duration_minutes: session.duration_minutes, ...(typeof session.label === 'string' && session.label.trim() ? { label: session.label.trim() } : {}) })
  }
  if (new Set(sessions.map((s) => s.time)).size !== sessions.length) return null
  if (!Array.isArray(excluded_dates ?? []) || ((excluded_dates ?? []) as unknown[]).some((d) => typeof d !== 'string' || Number.isNaN(dayValue(d)))) return null
  if (default_capacity !== null && default_capacity !== undefined && !isInt(default_capacity, 1, 1_000_000)) return null
  const rule: RecurrenceRule = {
    frequency, interval, times: sessions, start,
    ...(typeof until === 'string' ? { until } : { count: count as number }),
    excluded_dates: [...new Set((excluded_dates ?? []) as string[])].sort(),
    default_capacity: (default_capacity as number | null | undefined) ?? null,
  }
  if (frequency === 'weekly') {
    if (!Array.isArray(days_of_week) || days_of_week.length === 0 || days_of_week.some((d) => !WEEKDAYS.includes(d as Weekday))) return null
    rule.days_of_week = WEEKDAYS.filter((d) => days_of_week.includes(d))
  }
  if (frequency === 'monthly') {
    if (!isRecord(monthly)) return null
    if (monthly.by === 'day_of_month') {
      if (!Array.isArray(monthly.days) || monthly.days.length === 0 || monthly.days.some((d) => !isInt(d, 1, 31))) return null
      rule.monthly = { by: 'day_of_month', days: [...new Set(monthly.days as number[])].sort((a, b) => a - b) }
    } else if (monthly.by === 'week_position') {
      if (![1, 2, 3, 4, -1].includes(monthly.position as number) || !WEEKDAYS.includes(monthly.day as Weekday)) return null
      rule.monthly = { by: 'week_position', position: monthly.position as 1 | 2 | 3 | 4 | -1, day: monthly.day as Weekday }
    } else return null
  }
  return rule
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const dayLabel = (day: string) => { const d = new Date(dayValue(day)); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` }
const list = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} dan ${items.at(-1)}`
const POSITIONS: Record<number, string> = { 1: 'pertama', 2: 'kedua', 3: 'ketiga', 4: 'keempat', [-1]: 'terakhir' }

/** "Setiap 2 minggu pada Senin dan Kamis, pukul 09.00, mulai 1 Des 2026, 12 jadwal". */
export function describeRule(rule: RecurrenceRule, timezone: Timezone): string {
  const every = (unit: string) => rule.interval === 1 ? `Setiap ${unit}` : `Setiap ${rule.interval} ${unit}`
  let cadence = every(rule.frequency === 'daily' ? 'hari' : rule.frequency === 'weekly' ? 'minggu' : 'bulan')
  if (rule.frequency === 'weekly') cadence += ` pada ${list((rule.days_of_week ?? []).map((d) => WEEKDAY_LABELS[d]))}`
  if (rule.monthly?.by === 'day_of_month') cadence += ` pada tanggal ${list(rule.monthly.days.map(String))}`
  if (rule.monthly?.by === 'week_position') cadence += ` pada ${WEEKDAY_LABELS[rule.monthly.day]} ${POSITIONS[rule.monthly.position]}`
  const times = [...rule.times].sort((a, b) => a.time.localeCompare(b.time)).map((t) => t.time.replace(':', '.'))
  const end = rule.until ? `sampai ${dayLabel(rule.until)}` : `${rule.count} jadwal`
  return `${cadence}, pukul ${list(times)} ${TIMEZONES[timezone].label}, mulai ${dayLabel(rule.start)}, ${end}`
}

/** An existing date of the event, as regeneration needs it. */
export type ExistingDate = { id: number; starts_at: string; ends_at: string; label: string | null; generated: boolean; customized: boolean; orders: number; /** The start the rule gave it, when it was moved since. */ rule_starts_at?: string | null }

/**
 * What regenerating a schedule does to the dates an event has. A date the organizer edited by hand (`customized`) or
 * that has orders is never removed or changed. A generated date at the same start is kept and gets the rule's end and
 * label; generated dates the rule no longer produces are removed; new starts are added. Dates added by hand stay. The
 * old start of a date that was moved is not added again.
 */
export function planRegeneration(existing: ExistingDate[], generated: GeneratedDate[]) {
  const byStart = new Map(existing.map((date) => [date.starts_at, date]))
  const wanted = new Set(generated.map((date) => date.starts_at))
  const moved = new Set(existing.map((date) => date.rule_starts_at))
  const insert = generated.filter((date) => !byStart.has(date.starts_at) && !moved.has(date.starts_at))
  const update = generated.flatMap((date) => {
    const current = byStart.get(date.starts_at)
    if (!current || current.customized || current.orders > 0) return []
    return current.ends_at !== date.ends_at || current.label !== date.label || !current.generated ? [{ id: current.id, ...date }] : []
  })
  const remove = existing.filter((date) => date.generated && !date.customized && date.orders === 0 && !wanted.has(date.starts_at)).map((date) => date.id)
  return { insert, update, remove }
}
