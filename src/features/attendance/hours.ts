// Shared by client and server: no React, Hono, or database imports.
// Late, early-leave, and overtime minutes of one attendance row, ported from the old app's Penghitung class but done in
// minutes on one continuous timeline, so a shift that ends after midnight needs no special cases.

import { DEFAULT_WORK_DAYS, isWorkDay } from '@/features/shifts/work-days'

export type Hours = { late_min: number; early_min: number; overtime_min: number }
export type ShiftTimes = { start_time: string; end_time: string }

export const NO_HOURS: Hours = { late_min: 0, early_min: 0, overtime_min: 0 }

export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** A listed holiday, or a day of the week outside the shift's work days. */
export const isDayOff = (date: string, holiday: boolean, workDays: string = DEFAULT_WORK_DAYS) => holiday || !isWorkDay(workDays, date)

/** Minutes from local midnight of `date` to the local wall-clock moment (`atDate`, `atMinutes`). Later days give more than 1440. */
export const minutesSince = (date: string, atDate: string, atMinutes: number) =>
  Math.round((Date.parse(`${atDate}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 60_000) + atMinutes

/** Whether the shift ends the next day (end before start). */
const isOvernight = (shift: ShiftTimes) => toMinutes(shift.end_time) < toMinutes(shift.start_time)

/** How long before its start a shift just after midnight can be checked in to on the evening before. */
const EARLY_MIN = 4 * 60

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/**
 * The date a check-in at the local moment (`date`, `minutes`) belongs to: the day its shift begins.
 * - After midnight but before an overnight shift ends, that is the day before: someone 2 hours late for a 22:00 shift is late for
 *   yesterday's, and must be able to check in again tonight.
 * - Late in the evening, for a shift that starts at or soon after midnight, it is the day after: 23:50 is 10 minutes early for
 *   tomorrow's 00:00 shift, not a day late for today's.
 */
export function shiftDate(date: string, minutes: number, shift: ShiftTimes | null): string {
  if (!shift) return date
  if (isOvernight(shift)) return minutes < toMinutes(shift.end_time) ? addDays(date, -1) : date
  return minutes > toMinutes(shift.end_time) && minutes >= toMinutes(shift.start_time) + 1440 - EARLY_MIN ? addDays(date, 1) : date
}

/**
 * `inMinutes` and `outMinutes` count from local midnight of the attendance date (the check-out may pass 1440).
 * On a day off nothing is late or early and the whole stay is overtime. Otherwise late is the time after the shift start (without
 * the tolerance, which only decides the late flag), early the time before the shift end, and overtime the time after it.
 * Without a shift only a day off yields overtime.
 */
export function workHours(input: { shift: ShiftTimes | null; dayOff: boolean; inMinutes: number; outMinutes: number | null }): Hours {
  const { shift, dayOff, inMinutes, outMinutes } = input
  if (dayOff) return { late_min: 0, early_min: 0, overtime_min: outMinutes === null ? 0 : Math.max(0, outMinutes - inMinutes) }
  if (!shift) return NO_HOURS
  const start = toMinutes(shift.start_time)
  const endClock = toMinutes(shift.end_time)
  const overnight = isOvernight(shift)
  // Day shift: compared on the same day. Overnight shift: start-of-shift lateness on a 24-hour circle (01:00 against 22:00 is 3 hours late).
  const delta = overnight ? (((inMinutes - start + 720) % 1440) + 1440) % 1440 - 720 : inMinutes - start
  // An overnight shift ends the next morning, unless the check-in itself already came after midnight (before the end clock).
  const end = overnight && inMinutes > endClock ? endClock + 1440 : endClock
  return {
    late_min: Math.max(0, delta),
    early_min: outMinutes === null ? 0 : Math.max(0, end - outMinutes),
    overtime_min: outMinutes === null ? 0 : Math.max(0, outMinutes - end),
  }
}

/** `95` → `1j 35m`; zero → `–`. */
export function formatMinutes(minutes: number): string {
  if (!minutes) return '–'
  const hours = Math.floor(minutes / 60); const rest = minutes % 60
  return hours ? (rest ? `${hours}j ${rest}m` : `${hours}j`) : `${rest}m`
}
