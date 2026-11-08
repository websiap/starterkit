import { plainObject } from '@/features/common/contract'

export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Jakarta)' },
  { value: 'Asia/Makassar', label: 'WITA (Makassar)' },
  { value: 'Asia/Jayapura', label: 'WIT (Jayapura)' },
] as const

export type Timezone = (typeof TIMEZONES)[number]['value']

export type Settings = {
  /** Minutes after the shift start that still count as on time. */
  late_tolerance_min: number
  timezone: Timezone
}

export const SETTINGS_LIMITS = { toleranceMax: 240 } as const

export function parseSettings(value: unknown): Settings | null {
  const input = plainObject(value)
  if (!input) return null
  const { late_tolerance_min, timezone } = input
  if (typeof late_tolerance_min !== 'number' || !Number.isInteger(late_tolerance_min) || late_tolerance_min < 0 || late_tolerance_min > SETTINGS_LIMITS.toleranceMax) return null
  const zone = TIMEZONES.find((candidate) => candidate.value === timezone)
  return zone ? { late_tolerance_min, timezone: zone.value } : null
}
