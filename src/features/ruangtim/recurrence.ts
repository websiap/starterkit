// When repeating things happen (SPEC "Jadwal", "Pertanyaan", "Ulangi"): occurrences of events, the rounds of a check-in,
// and the runs of a recurring card. Everything is computed on wall-clock days in the company's time zone, so "every
// Monday at 09.00" stays 09.00. Pure: the Durable Object and the browser both use it; unit-tested in pure.test.ts.
import { addDays, dayKey, fromInputValue, weekday } from './app/format'

const DAY = 86_400_000
/** How far ahead a search for the next time goes (a monthly rule on the 31st needs a month or two). */
const SEARCH_DAYS = 400

/** Monday 0 … Sunday 6, like `weekday` in app/format.ts. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6
export const WEEKDAY_LABELS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] as const
export const WEEKDAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const

const pad = (value: number) => String(value).padStart(2, '0')

/** `HH:MM` (24 hours), or null. */
export function timeOfDay(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{1,2})[.:](\d{2})$/.exec(value.trim())
  if (!match || +match[1]! > 23 || +match[2]! > 59) return null
  return `${pad(+match[1]!)}:${match[2]}`
}

/** `YYYY-MM-DD`, or null. */
export function dayValue(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y!, m! - 1, d!))
  return date.getUTCMonth() === m! - 1 && date.getUTCDate() === d ? value : null
}

/** The moment `time` (`HH:MM`) on day `key` in `timeZone`. */
export const atLocal = (key: string, time: string, timeZone: string) => fromInputValue(`${key}T${time}`, timeZone)!

/** `HH:MM` of `at` in `timeZone`. */
export function localTime(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(at))
  const value = (type: string) => parts.find(part => part.type === type)!.value
  return `${value('hour')}:${value('minute')}`
}

const daysInMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate()
}
const dayOfMonth = (key: string) => Number(key.slice(8, 10))

/** Whether `key` is day `dom` of its month; a month without that day uses its last day (the 31st → 30 Nov). */
export const isMonthDay = (key: string, dom: number) => dayOfMonth(key) === Math.min(dom, daysInMonth(key))

/** `key` moved by whole months, keeping the day (or the month's last day). */
export function addMonths(key: string, months: number) {
  const [y, m, d] = key.split('-').map(Number)
  const first = new Date(Date.UTC(y!, m! - 1 + months, 1))
  const target = `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-01`
  return `${target.slice(0, 8)}${pad(Math.min(d!, daysInMonth(target)))}`
}

/**
 * The first time after `after` (strictly) on a day `matches` accepts, at `time`, from day `from` on and up to day
 * `until` (inclusive). Null when there is none within a year or so.
 */
function nextOn(after: number, time: string, timeZone: string, matches: (key: string) => boolean, from: string | null = null, until: string | null = null): number | null {
  let key = dayKey(after, timeZone)
  if (from && key < from) key = from
  for (let step = 0; step < SEARCH_DAYS; step++, key = addDays(key, 1)) {
    if (until && key > until) return null
    if (!matches(key)) continue
    const at = atLocal(key, time, timeZone)
    if (at > after) return at
  }
  return null
}

/** The last time at or before `atOrBefore` on a matching day, not before `notBefore`. Null when there is none. */
function lastOn(atOrBefore: number, notBefore: number, time: string, timeZone: string, matches: (key: string) => boolean, from: string | null = null, until: string | null = null): number | null {
  let key = dayKey(atOrBefore, timeZone)
  if (until && key > until) key = until
  for (let step = 0; step < SEARCH_DAYS; step++, key = addDays(key, -1)) {
    if (from && key < from) return null
    if (!matches(key)) continue
    const at = atLocal(key, time, timeZone)
    if (at < notBefore) return null
    if (at <= atOrBefore) return at
  }
  return null
}

// ---- Events ----

export type EventRepeat =
  | { freq: 'none' }
  | {
    freq: 'daily' | 'weekly' | 'monthly'
    /** Weekly: the days (default: the day of the first occurrence). */
    days?: Weekday[]
    /** Last day (inclusive), `YYYY-MM-DD`. */
    until: string | null
    /** Number of occurrences, cancelled ones included. */
    count: number | null
  }

export type EventTiming = { startsAt: number; endsAt: number; allDay: boolean; repeat: EventRepeat }

export type Occurrence = { start: number; end: number }

/** Whether day `key` has an occurrence of an event whose first day is `firstKey`. */
function eventDay(repeat: EventRepeat, firstKey: string, key: string): boolean {
  if (key < firstKey) return false
  switch (repeat.freq) {
    case 'none': return key === firstKey
    case 'daily': return true
    case 'weekly': return (repeat.days?.length ? repeat.days : [weekday(firstKey) as Weekday]).includes(weekday(key) as Weekday)
    case 'monthly': return isMonthDay(key, dayOfMonth(firstKey))
  }
}

/**
 * Occurrences that overlap `[from, to)`, oldest first, without the `cancelled` ones (their start times). At most
 * `limit`. Each keeps the first one's wall-clock start and its length.
 */
export function eventOccurrences(event: EventTiming, from: number, to: number, timeZone: string, cancelled: ReadonlySet<number> = new Set(), limit = 500): Occurrence[] {
  const length = Math.max(0, event.endsAt - event.startsAt)
  const firstKey = dayKey(event.startsAt, timeZone)
  const time = event.allDay ? '00:00' : localTime(event.startsAt, timeZone)
  const repeat = event.repeat
  const result: Occurrence[] = []
  if (repeat.freq === 'none') {
    if (event.startsAt < to && event.startsAt + Math.max(length, 1) > from && !cancelled.has(event.startsAt)) result.push({ start: event.startsAt, end: event.startsAt + length })
    return result
  }
  // Counting needs every occurrence from the first; otherwise start a little before `from` (long events overlap it).
  let key = repeat.count === null ? [firstKey, dayKey(from - length - DAY, timeZone)].sort()[1]! : firstKey
  let seen = 0
  const lastKey = dayKey(to, timeZone)
  for (let guard = 0; guard < 20_000 && key <= lastKey; guard++, key = addDays(key, 1)) {
    if (repeat.until && key > repeat.until) break
    if (!eventDay(repeat, firstKey, key)) continue
    seen++
    if (repeat.count !== null && seen > repeat.count) break
    const start = key === firstKey ? event.startsAt : atLocal(key, time, timeZone)
    if (start >= to) break
    if (start + Math.max(length, 1) <= from || cancelled.has(start)) continue
    result.push({ start, end: start + length })
    if (result.length >= limit) break
  }
  return result
}

/** Whether `start` is one of the event's occurrences (cancelled or not). */
export function isOccurrence(event: EventTiming, start: number, timeZone: string): boolean {
  return eventOccurrences(event, start, start + 1, timeZone, new Set(), 5).some(occurrence => occurrence.start === start)
}

/** The first occurrence starting after `after` (strictly), within about a year. */
export function nextOccurrence(event: EventTiming, after: number, timeZone: string, cancelled: ReadonlySet<number> = new Set()): Occurrence | null {
  return eventOccurrences(event, after + 1, after + SEARCH_DAYS * DAY, timeZone, cancelled, 50).find(occurrence => occurrence.start > after) ?? null
}

/** The times reminders go out for occurrences starting after `after`: `minutes` before (if set) and at the start. */
export function nextEventReminder(event: EventTiming, minutes: number | null, after: number, timeZone: string, cancelled: ReadonlySet<number> = new Set()): { at: number; start: number } | null {
  const lead = (minutes ?? 0) * 60_000
  // An occurrence whose early reminder is past may still have its "starting now" one ahead.
  for (const occurrence of eventOccurrences(event, after - lead, after + SEARCH_DAYS * DAY, timeZone, cancelled, 60)) {
    const times = [...(minutes ? [occurrence.start - lead] : []), occurrence.start].filter(at => at > after)
    if (times.length) return { at: Math.min(...times), start: occurrence.start }
  }
  return null
}

// ---- Check-ins ----

/** The next round of a check-in asked on `days` at `time`, after `after`. */
export const nextCheckinAt = (days: readonly number[], time: string, after: number, timeZone: string) =>
  days.length ? nextOn(after, time, timeZone, key => days.includes(weekday(key))) : null

/** The latest round time at or before `now` and not before `notBefore` (a missed week opens one round, not five). */
export const lastCheckinAt = (days: readonly number[], time: string, now: number, notBefore: number, timeZone: string) =>
  days.length ? lastOn(now, notBefore, time, timeZone, key => days.includes(weekday(key))) : null

// ---- Recurring cards (Ulangi) ----

export type CardFrequency = 'daily' | 'weekly' | 'monthly'
export type NameSuffix = 'none' | 'date' | 'week' | 'sequence'
export const COPY_OPTIONS = ['labels', 'members', 'checklists', 'items', 'itemMembers', 'attachments'] as const
export type CopyOption = (typeof COPY_OPTIONS)[number]

export type CardRule = {
  frequency: CardFrequency
  /** Weekly: the days. */
  days: Weekday[]
  /** Monthly: the day of the month (a shorter month uses its last day). */
  dayOfMonth: number
  /** When the card is made, `HH:MM`. */
  time: string
  /** First day, `YYYY-MM-DD`. */
  start: string
  /** Last day (inclusive), or null. */
  end: string | null
  suffix: NameSuffix
  copy: Record<CopyOption, boolean>
}

const ruleDay = (rule: CardRule) => (key: string) =>
  rule.frequency === 'daily' || (rule.frequency === 'weekly' ? rule.days.includes(weekday(key) as Weekday) : isMonthDay(key, rule.dayOfMonth))

/** The next run after `after`, or null when the rule has ended. */
export const nextCardRun = (rule: CardRule, after: number, timeZone: string) => nextOn(after, rule.time, timeZone, ruleDay(rule), rule.start, rule.end)

/** The latest run at or before `now` and not before `notBefore` (catch-up: one card for missed runs). */
export const lastCardRun = (rule: CardRule, now: number, notBefore: number, timeZone: string) => lastOn(now, notBefore, rule.time, timeZone, ruleDay(rule), rule.start, rule.end)

/** The generated card's due date: the next day, a week later, or the same day next month (same time). */
export function cardDueAt(rule: CardRule, runAt: number, timeZone: string) {
  const key = dayKey(runAt, timeZone)
  const time = localTime(runAt, timeZone)
  const due = rule.frequency === 'daily' ? addDays(key, 1) : rule.frequency === 'weekly' ? addDays(key, 7) : addMonths(key, 1)
  return atLocal(due, time, timeZone)
}

/** ISO week number of a day key. */
export function isoWeek(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(Date.UTC(y!, m! - 1, d!))
  date.setUTCDate(date.getUTCDate() + 3 - ((date.getUTCDay() + 6) % 7))
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4))
  return 1 + Math.round(((date.getTime() - firstThursday.getTime()) / DAY - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
}

/** The generated card's name: the source's, with the run's date, week, or sequence number. At most 200 characters. */
export function cardRunName(name: string, suffix: NameSuffix, runAt: number, sequence: number, timeZone: string) {
  const key = dayKey(runAt, timeZone)
  const tail = suffix === 'date' ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(runAt)
    : suffix === 'week' ? `Minggu ${isoWeek(key)}`
    : suffix === 'sequence' ? `#${sequence}`
    : ''
  if (!tail) return name.slice(0, 200)
  return `${name.slice(0, 200 - tail.length - 3)} · ${tail}`
}

/** "Setiap hari 08.00", "Setiap Senin, Rabu 09.00", "Setiap tanggal 1 08.00". */
export function describeRule(rule: Pick<CardRule, 'frequency' | 'days' | 'dayOfMonth' | 'time'>) {
  const time = rule.time.replace(':', '.')
  if (rule.frequency === 'daily') return `Setiap hari ${time}`
  if (rule.frequency === 'weekly') return `Setiap ${describeDays(rule.days)} ${time}`
  return `Setiap tanggal ${rule.dayOfMonth} ${time}`
}

/** "Senin–Jumat", "hari" (all seven), "Senin, Rabu": runs of three or more days are written as a range. */
export function describeDays(days: readonly number[]) {
  const sorted = [...new Set(days)].sort()
  if (sorted.length === 7) return 'hari'
  const parts: string[] = []
  for (let index = 0; index < sorted.length;) {
    let end = index
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end]! + 1) end++
    if (end - index >= 2) parts.push(`${WEEKDAY_LABELS[sorted[index]!]}–${WEEKDAY_LABELS[sorted[end]!]}`)
    else for (let day = index; day <= end; day++) parts.push(WEEKDAY_LABELS[sorted[day]!])
    index = end + 1
  }
  return parts.join(', ')
}
