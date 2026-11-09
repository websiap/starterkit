// Shared by client and server: no React, Hono, or database imports.

/** Indonesia has no daylight saving time, so each zone is a fixed offset from UTC. */
export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Jakarta)', offset_min: 420 },
  { value: 'Asia/Makassar', label: 'WITA (Makassar)', offset_min: 480 },
  { value: 'Asia/Jayapura', label: 'WIT (Jayapura)', offset_min: 540 },
] as const

export type Timezone = (typeof TIMEZONES)[number]['value']

const offsetOf = (timezone: Timezone) => TIMEZONES.find((zone) => zone.value === timezone)!.offset_min

/** `YYYY-MM-DDTHH:MM` (what a datetime-local input holds) read as a wall-clock time in `timezone`, as an instant. */
export const localInputToUtc = (local: string, timezone: Timezone) => new Date(Date.parse(`${local}:00Z`) - offsetOf(timezone) * 60_000)

/** An instant as `YYYY-MM-DDTHH:MM` wall-clock time in `timezone`, ready for a datetime-local input. */
export const utcToLocalInput = (iso: string, timezone: Timezone) => new Date(Date.parse(iso) + offsetOf(timezone) * 60_000).toISOString().slice(0, 16)
