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
  /**
   * Whether the selfie dialog offers "pick a photo" next to the live camera. A display setting only: the server cannot tell a
   * camera picture from an uploaded one, so it is not a security control. Off by default.
   */
  allow_photo_upload: boolean
}

export const SETTINGS_LIMITS = { toleranceMax: 240 } as const

export function parseSettings(value: unknown): Settings | null {
  const input = plainObject(value)
  if (!input) return null
  const { late_tolerance_min, timezone, allow_photo_upload } = input
  if (typeof allow_photo_upload !== 'boolean') return null
  if (typeof late_tolerance_min !== 'number' || !Number.isInteger(late_tolerance_min) || late_tolerance_min < 0 || late_tolerance_min > SETTINGS_LIMITS.toleranceMax) return null
  const zone = TIMEZONES.find((candidate) => candidate.value === timezone)
  return zone ? { late_tolerance_min, timezone: zone.value, allow_photo_upload } : null
}
