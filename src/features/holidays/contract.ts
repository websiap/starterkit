import { isIsoDate, plainObject, text } from '@/features/common/contract'

export type Holiday = { date: string; name: string }

export const HOLIDAY_LIMITS = { name: 100 } as const

export function parseHoliday(value: unknown): Holiday | null {
  const input = plainObject(value)
  if (!input) return null
  const name = text(input.name, HOLIDAY_LIMITS.name, true)
  return name && isIsoDate(input.date) ? { date: input.date, name } : null
}

/** The name only, for updating an existing date. */
export function parseHolidayName(value: unknown): string | null {
  return text(plainObject(value)?.name, HOLIDAY_LIMITS.name, true)
}
