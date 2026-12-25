import { isIsoDate, plainObject, text } from '@/features/common/contract'
import { parseWorkDays } from './work-days'

export type Shift = {
  id: number
  name: string
  /** HH:MM, 24-hour, in the app timezone. */
  start_time: string
  /** HH:MM. Earlier than `start_time` means the shift ends the next day. */
  end_time: string
  /** The days of the week it works (work-days.ts). */
  work_days: string
  created_at: string
  employee_count: number
}

export type ShiftInput = Pick<Shift, 'name' | 'start_time' | 'end_time'> & {
  /** Left out: Monday to Saturday for a new shift, unchanged for an existing one. */
  work_days?: string
  /** Changing `work_days` of an existing shift: the first date the new days apply to. Default: today. */
  work_days_from?: string
}

export const SHIFT_LIMITS = { name: 100 } as const
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function parseShift(value: unknown): ShiftInput | null {
  const input = plainObject(value)
  if (!input) return null
  const name = text(input.name, SHIFT_LIMITS.name, true)
  const { start_time, end_time } = input
  if (!name || typeof start_time !== 'string' || typeof end_time !== 'string' || !TIME.test(start_time) || !TIME.test(end_time) || start_time === end_time) return null
  const work_days = input.work_days === undefined ? undefined : parseWorkDays(input.work_days)
  const { work_days_from } = input
  if (work_days === null || (work_days_from !== undefined && !isIsoDate(work_days_from))) return null
  return { name, start_time, end_time, work_days, work_days_from }
}

/** Into how many shifts a set can divide 24 hours. */
export const SHIFT_SET_PARTS = { min: 2, max: 12 } as const
export const isShiftSetParts = (parts: number) => Number.isInteger(parts) && parts >= SHIFT_SET_PARTS.min && parts <= SHIFT_SET_PARTS.max

const clock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** Default names. Two or three shifts are named by the time of day, starting from the one that begins closest to 07:00; more are numbered. */
function defaultNames(starts: number[]): string[] {
  const names = starts.length === 2 ? ['Pagi', 'Malam'] : starts.length === 3 ? ['Pagi', 'Siang', 'Malam'] : null
  if (!names) return starts.map((_, index) => `Shift ${index + 1}`)
  const fromSeven = starts.map((start) => Math.abs((start - 7 * 60 + 720 + 1440) % 1440 - 720))
  const morning = fromSeven.indexOf(Math.min(...fromSeven))
  return starts.map((_, index) => names[(index - morning + names.length) % names.length]!)
}

/**
 * `parts` shifts of equal length, one after another, that together cover 24 hours from `start` (HH:MM). Where 24 hours do not divide
 * into whole minutes (7, 11), the boundaries are rounded, so lengths differ by a minute but there is still no gap.
 */
export function shiftSet(start: string, parts: number): ShiftInput[] {
  const first = Number(start.slice(0, 2)) * 60 + Number(start.slice(3))
  const starts = Array.from({ length: parts }, (_, index) => (first + Math.round((index * 1440) / parts)) % 1440)
  const names = defaultNames(starts)
  return starts.map((minutes, index) => ({ name: names[index]!, start_time: clock(minutes), end_time: clock(starts[(index + 1) % parts]!) }))
}

/** A set to create: the start of the first shift, a name for each, and the work days they share. The hours are computed here, so a set never has a gap. */
export function parseShiftSet(value: unknown): ShiftInput[] | null {
  const input = plainObject(value)
  if (!input || typeof input.start_time !== 'string' || !TIME.test(input.start_time) || !Array.isArray(input.names)) return null
  const names = input.names.map((name) => text(name, SHIFT_LIMITS.name, true))
  if (!isShiftSetParts(names.length) || names.some((name) => !name)) return null
  const work_days = input.work_days === undefined ? undefined : parseWorkDays(input.work_days)
  if (work_days === null) return null
  return shiftSet(input.start_time, names.length).map((shift, index) => ({ ...shift, name: names[index]!, work_days }))
}
