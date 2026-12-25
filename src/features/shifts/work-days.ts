// Shared by client and server: no React, Hono, or database imports.
// The days of the week a shift works. Kept as a string of `Date.getUTCDay()` digits (0 is Sunday), Monday first: `12345` is Monday to
// Friday. An overnight shift counts by the day it begins. A holiday is a day off for every shift.

export const WEEKDAYS = [
  { value: '1', short: 'Sen', name: 'Senin' },
  { value: '2', short: 'Sel', name: 'Selasa' },
  { value: '3', short: 'Rab', name: 'Rabu' },
  { value: '4', short: 'Kam', name: 'Kamis' },
  { value: '5', short: 'Jum', name: 'Jumat' },
  { value: '6', short: 'Sab', name: 'Sabtu' },
  { value: '0', short: 'Min', name: 'Minggu' },
] as const

/** Monday to Saturday: what every shift had before migration absensi_0010, and what an employee without a shift has. */
export const DEFAULT_WORK_DAYS = '123456'

/** The days in week order, or null unless there are one to seven different ones. */
export function parseWorkDays(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[0-6]{1,7}$/.test(value) || new Set(value).size !== value.length) return null
  return WEEKDAYS.map((day) => day.value).filter((day) => value.includes(day)).join('')
}

const weekday = (date: string) => String(new Date(`${date}T00:00:00Z`).getUTCDay())
export const isWorkDay = (days: string, date: string): boolean => days.includes(weekday(date))
/** `Hari Sabtu`: the name of a weekly day off. */
export const dayOffLabel = (date: string): string => `Hari ${WEEKDAYS.find((day) => day.value === weekday(date))!.name}`

/** One employee's work days: those of the shift they have now, and until which date earlier ones applied (oldest first). */
export type WorkRule = { current: string; past: { until: string; days: string }[] }
export const workDaysOn = (rule: WorkRule, date: string): string => rule.past.find((entry) => date <= entry.until)?.days ?? rule.current

/** `Sen–Jum`, `Sen, Rab, Jum`, or `Setiap hari`. Three or more days in a row are written as a range. */
export function workDaysLabel(days: string): string {
  if (days.length === WEEKDAYS.length) return 'Setiap hari'
  const at = WEEKDAYS.flatMap((day, index) => (days.includes(day.value) ? [index] : []))
  const first = at[0]!; const last = at.at(-1)!
  return at.length > 2 && last - first === at.length - 1 ? `${WEEKDAYS[first]!.short}–${WEEKDAYS[last]!.short}` : at.map((index) => WEEKDAYS[index]!.short).join(', ')
}
