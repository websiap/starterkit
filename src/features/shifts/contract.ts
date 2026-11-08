import { plainObject, text } from '@/features/common/contract'

export type Shift = {
  id: number
  name: string
  /** HH:MM, 24-hour, in the app timezone. */
  start_time: string
  /** HH:MM. Earlier than `start_time` means the shift ends the next day. */
  end_time: string
  created_at: string
  employee_count: number
}

export type ShiftInput = Pick<Shift, 'name' | 'start_time' | 'end_time'>

export const SHIFT_LIMITS = { name: 100 } as const
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function parseShift(value: unknown): ShiftInput | null {
  const input = plainObject(value)
  if (!input) return null
  const name = text(input.name, SHIFT_LIMITS.name, true)
  const { start_time, end_time } = input
  if (!name || typeof start_time !== 'string' || typeof end_time !== 'string' || !TIME.test(start_time) || !TIME.test(end_time) || start_time === end_time) return null
  return { name, start_time, end_time }
}
