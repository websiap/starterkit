// Timezone-aware date & dynamic due-date arithmetic for AlurKerja.
// Pure TypeScript using built-in Intl APIs (works in workerd and browsers).

import type { ScheduleRule } from './contract-automation'

export type DueDateAnchor = 'run_start' | 'task_completed' | 'date_field'
export type DueDateUnit = 'hours' | 'days' | 'business_days'

export type DueDateRule = {
  anchor: DueDateAnchor
  anchorKey?: string
  offsetValue: number
  offsetUnit: DueDateUnit
}

export type DueBucket = 'overdue' | 'today' | 'this_week' | 'upcoming' | 'no_due'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number // 0 = Sun, 1 = Mon, ..., 6 = Sat
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

const VALID_TZ_FALLBACK = 'Asia/Jakarta'

function safeTimezone(tz: string | undefined | null): string {
  if (!tz) return VALID_TZ_FALLBACK
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0)
    return tz
  } catch {
    return VALID_TZ_FALLBACK
  }
}

export function zonedParts(ms: number, timezone: string): ZonedParts {
  const tz = safeTimezone(timezone)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0'
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAY_MAP[get('weekday')] ?? 0,
  }
}

/** Returns UTC epoch ms for a local wall-clock date/time in `timezone`. */
export function zonedToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timezone: string,
): number {
  const tz = safeTimezone(timezone)
  // Start with UTC guess and refine by comparing formatted local time against target.
  let guess = Date.UTC(year, month - 1, day, hour, minute, second)
  for (let i = 0; i < 2; i++) {
    const actual = zonedParts(guess, tz)
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second)
    const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second)
    const diff = targetAsUtc - actualAsUtc
    if (diff === 0) break
    guess += diff
  }
  return guess
}

/** Converts an ISO date (`YYYY-MM-DD`) to 17:00 local wall-clock time in `timezone` (end-of-workday anchor). */
export function isoDateToAnchorMs(isoDate: string, timezone: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    return null
  }
  return zonedToUtcMs(year, month, day, 17, 0, 0, timezone)
}

/** Formats an epoch ms as `YYYY-MM-DD` in `timezone`. */
export function isoDateInTimezone(ms: number, timezone: string): string {
  const p = zonedParts(ms, timezone)
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

/**
 * Computes a dynamic due date timestamp (UTC ms) from `anchorMs` and `rule` using `timezone`.
 * - `hours`: adds `offsetValue * 3600_000` ms directly.
 * - `days`: adds `offsetValue` calendar days in `timezone`, preserving local time of day.
 * - `business_days`: steps `offsetValue` weekdays (Mon–Fri) in `timezone`, skipping Saturday and Sunday.
 *   If `offsetValue === 0` and the anchor falls on a weekend, moves forward to Monday.
 */
export function computeDueAt(anchorMs: number, rule: DueDateRule, timezone: string): number {
  const tz = safeTimezone(timezone)
  if (rule.offsetUnit === 'hours') {
    return anchorMs + rule.offsetValue * HOUR_MS
  }

  const p = zonedParts(anchorMs, tz)
  const cursor = new Date(Date.UTC(p.year, p.month - 1, p.day))

  if (rule.offsetUnit === 'days') {
    cursor.setUTCDate(cursor.getUTCDate() + rule.offsetValue)
    return zonedToUtcMs(
      cursor.getUTCFullYear(),
      cursor.getUTCMonth() + 1,
      cursor.getUTCDate(),
      p.hour,
      p.minute,
      p.second,
      tz,
    )
  }

  // business_days
  const step = rule.offsetValue < 0 ? -1 : 1
  let remaining = Math.abs(rule.offsetValue)
  if (remaining === 0) {
    while (cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6) {
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  } else {
    while (remaining > 0) {
      cursor.setUTCDate(cursor.getUTCDate() + step)
      const dayOfWeek = cursor.getUTCDay()
      if (dayOfWeek !== 0 && dayOfWeek !== 6) remaining--
    }
  }

  return zonedToUtcMs(
    cursor.getUTCFullYear(),
    cursor.getUTCMonth() + 1,
    cursor.getUTCDate(),
    p.hour,
    p.minute,
    p.second,
    tz,
  )
}

/** Groups a due timestamp into a My Work bucket relative to `nowMs` in `timezone`. */
export function dueBucket(dueAt: number | null, nowMs: number, timezone: string): DueBucket {
  if (dueAt === null) return 'no_due'
  const tz = safeTimezone(timezone)
  const todayIso = isoDateInTimezone(nowMs, tz)
  const dueIso = isoDateInTimezone(dueAt, tz)
  if (dueIso < todayIso) return 'overdue'
  if (dueIso === todayIso) return 'today'
  const weekEndIso = isoDateInTimezone(nowMs + 7 * DAY_MS, tz)
  if (dueIso <= weekEndIso) return 'this_week'
  return 'upcoming'
}

/** The start of the working day (08:00) of an ISO date in `timezone`: when a snooze ends. */
export function isoDateToMorningMs(isoDate: string, timezone: string): number {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number]
  return zonedToUtcMs(year, month, day, 8, 0, 0, timezone)
}

/** The last second of an ISO date in `timezone`. */
export function isoDateToDayEndMs(isoDate: string, timezone: string): number {
  const [year, month, day] = isoDate.split('-').map(Number) as [number, number, number]
  return zonedToUtcMs(year, month, day, 23, 59, 59, timezone)
}

/** The first moment after `afterMs` that `rule` names, in `timezone`. */
export function nextOccurrence(rule: ScheduleRule, afterMs: number, timezone: string): number | null {
  const start = Date.parse(`${rule.startDate}T00:00:00Z`)
  const today = Date.parse(`${isoDateInTimezone(afterMs, timezone)}T00:00:00Z`)
  const [hour, minute] = rule.time.split(':').map(Number) as [number, number]
  // Weeks count from the Monday of the start date.
  const firstMonday = start - ((new Date(start).getUTCDay() + 6) % 7) * DAY_MS
  const startDay = new Date(start)

  const matches = (day: number): boolean => {
    const date = new Date(day)
    if (rule.unit === 'day') return ((day - start) / DAY_MS) % rule.every === 0
    if (rule.unit === 'week') {
      return rule.weekdays.includes(date.getUTCDay()) && Math.floor((day - firstMonday) / (7 * DAY_MS)) % rule.every === 0
    }
    const months = (date.getUTCFullYear() - startDay.getUTCFullYear()) * 12 + date.getUTCMonth() - startDay.getUTCMonth()
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    return months % rule.every === 0 && date.getUTCDate() === Math.min(rule.monthDay, lastDay)
  }

  // Two rounds of the longest interval (24 months), so there is always a match.
  const from = Math.max(start, today)
  for (let i = 0; i <= 1500; i++) {
    const day = from + i * DAY_MS
    if (!matches(day)) continue
    const date = new Date(day)
    const at = zonedToUtcMs(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour, minute, 0, timezone)
    if (at > afterMs) return at
  }
  return null
}
