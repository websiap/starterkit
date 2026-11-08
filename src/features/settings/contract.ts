import { plainObject } from '@/features/common/contract'

/** Indonesia has no daylight saving time, so each zone is a fixed offset from UTC. */
export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Jakarta)', offset_min: 420 },
  { value: 'Asia/Makassar', label: 'WITA (Makassar)', offset_min: 480 },
  { value: 'Asia/Jayapura', label: 'WIT (Jayapura)', offset_min: 540 },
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
  /**
   * Whether check-in and check-out must match the employee's enrolled face. Off by default: a selfie alone is enough. The match is
   * computed in the employee's browser and the server compares the numbers it receives, so it stops casual buddy punching but a
   * person who tampers with the app can still send numbers of their own.
   */
  require_face: boolean
}

export const SETTINGS_LIMITS = { toleranceMax: 240 } as const

export function parseSettings(value: unknown): Settings | null {
  const input = plainObject(value)
  if (!input) return null
  const { late_tolerance_min, timezone, allow_photo_upload, require_face } = input
  if (typeof allow_photo_upload !== 'boolean' || typeof require_face !== 'boolean') return null
  if (typeof late_tolerance_min !== 'number' || !Number.isInteger(late_tolerance_min) || late_tolerance_min < 0 || late_tolerance_min > SETTINGS_LIMITS.toleranceMax) return null
  const zone = TIMEZONES.find((candidate) => candidate.value === timezone)
  return zone ? { late_tolerance_min, timezone: zone.value, allow_photo_upload, require_face } : null
}

const offsetOf = (timezone: Timezone) => TIMEZONES.find((zone) => zone.value === timezone)!.offset_min

/** `YYYY-MM-DDTHH:MM` (what a datetime-local input holds) read as a wall-clock time in `timezone`, as an instant. */
export const localInputToUtc = (local: string, timezone: Timezone) => new Date(Date.parse(`${local}:00Z`) - offsetOf(timezone) * 60_000)

/** An instant as `YYYY-MM-DDTHH:MM` wall-clock time in `timezone`, ready for a datetime-local input. */
export const utcToLocalInput = (iso: string, timezone: Timezone) => new Date(Date.parse(iso) + offsetOf(timezone) * 60_000).toISOString().slice(0, 16)
