// Pure timezone helpers for Flowkit's daily and weekly scheduler triggers.
// Safe on both client and server. Fixed offsets only (Indonesia has no DST).

export const SCHEDULE_TIMEZONE_OFFSETS = {
  WIB: 7,
  WITA: 8,
  WIT: 9,
  UTC: 0,
} as const

export type ScheduleTimezone = keyof typeof SCHEDULE_TIMEZONE_OFFSETS

export const SCHEDULE_TIMEZONE_OPTIONS = [
  { label: 'WIB (UTC+7)', value: 'WIB' },
  { label: 'WITA (UTC+8)', value: 'WITA' },
  { label: 'WIT (UTC+9)', value: 'WIT' },
  { label: 'UTC', value: 'UTC' },
] as const

export const WEEKDAY_LABELS = [
  'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu',
] as const

const HOUR_MS = 3_600_000

/** Resolve a stored or incoming timezone value. Missing or unknown values always mean UTC. */
export function normalizeScheduleTimezone(raw: unknown): ScheduleTimezone {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(SCHEDULE_TIMEZONE_OFFSETS, raw)) {
    return raw as ScheduleTimezone
  }
  return 'UTC'
}

export function scheduleTimezoneOffsetMs(raw: unknown): number {
  return SCHEDULE_TIMEZONE_OFFSETS[normalizeScheduleTimezone(raw)] * HOUR_MS
}

/**
 * Resolve the displayed value for a Select field in the flow editor.
 * For scheduler.timezone, missing or unknown values MUST show as UTC (never defaultValue WIB)
 * so opening and saving an old step never shifts its schedule.
 */
export function resolveEditorSelectValue(appKey: string, fieldKey: string, raw: unknown, defaultValue: unknown): string {
  if (appKey === 'scheduler' && fieldKey === 'timezone') {
    return normalizeScheduleTimezone(raw)
  }
  return String(raw ?? defaultValue ?? '')
}
