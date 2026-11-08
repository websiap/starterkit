import { isId, isIsoDate, plainObject, text } from '@/features/common/contract'
import type { ReportKind } from '@/features/attendance/contract'
import type { Timezone } from '@/features/settings/contract'

// Shared by client and server: no React, Hono, or database imports.

export type DashboardSummary = {
  /** Today's local date, and the zone it was computed in. */
  date: string
  timezone: Timezone
  /** Active employees. The four counts below partition them: present, on leave (and not present), and not here yet. */
  total: number
  present: number
  /** Subset of `present`. */
  late: number
  /** Subset of `present`: checked in, not out yet. */
  still_in: number
  on_leave: number
  absent: number
  pending_leave: number
  /** The first employees who have neither checked in nor an approved leave today. */
  absent_list: { user_id: number; name: string; shift: string | null; start_time: string | null }[]
}

export type ReportRow = {
  id: number
  user_id: number
  username: string
  name: string
  /** The employee's current shift (the row does not remember the shift it was recorded under). */
  shift_name: string | null
  date: string
  check_in_at: string
  check_out_at: string | null
  late: boolean
  /** Minutes stored with the row when it was written: after the shift start (no tolerance), before the shift end, and after it (or the whole stay on a day off). */
  late_min: number
  early_min: number
  overtime_min: number
  location_name: string | null
  check_in_photo: boolean
  check_out_photo: boolean
  report_start: boolean
  report_end: boolean
  corrected: boolean
}

export type AuditEntry = {
  id: number
  created_at: string
  admin: string | null
  note: string
  before_in: string | null
  before_out: string | null
  after_in: string
  after_out: string | null
}

export type ReportDetail = {
  id: number
  date: string
  employee: { user_id: number; name: string; username: string; position: string }
  shift: { name: string; start_time: string; end_time: string } | null
  location: { id: number; name: string; latitude: number; longitude: number; radius_m: number } | null
  check_in_at: string
  check_in_lat: number | null
  check_in_lng: number | null
  /** Meters from the work location's center; null without a fix or a location. */
  check_in_distance_m: number | null
  late: boolean
  late_min: number
  early_min: number
  overtime_min: number
  check_out_at: string | null
  check_out_lat: number | null
  check_out_lng: number | null
  check_out_distance_m: number | null
  check_in_photo: boolean
  check_out_photo: boolean
  /** Distance to the enrolled face when the punch was verified, otherwise null. Smaller is closer; a match is below the threshold. */
  check_in_face: number | null
  check_out_face: number | null
  reports: { kind: ReportKind; note: string; created_at: string }[]
  corrected_at: string | null
  corrected_by: string | null
  audit: AuditEntry[]
}

/** Times are wall-clock in the app timezone, `YYYY-MM-DDTHH:MM`, as a datetime-local input holds them. */
export type CorrectionFields = { check_in: string; check_out: string | null; note: string }
export type NewCorrection = CorrectionFields & { user_id: number }

/** The CSV export stops here, so one request stays small on the Free plan; the response says when it was cut. */
export const EXPORT_MAX_ROWS = 5000
export const CORRECTION_NOTE_MAX = 500
export const MAX_SHIFT_HOURS = 24
const LOCAL_DATETIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/
const isLocalDateTime = (value: unknown): value is string => typeof value === 'string' && LOCAL_DATETIME.test(value) && isIsoDate(value.slice(0, 10))

export function parseCorrection(value: unknown): CorrectionFields | null {
  const input = plainObject(value)
  if (!input) return null
  const note = text(input.note, CORRECTION_NOTE_MAX, true)
  const { check_in, check_out } = input
  if (!note || !isLocalDateTime(check_in) || (check_out !== null && !isLocalDateTime(check_out))) return null
  return { check_in, check_out, note }
}

export function parseNewCorrection(value: unknown): NewCorrection | null {
  const fields = parseCorrection(value)
  const userId = plainObject(value)?.user_id
  return fields && isId(userId) ? { ...fields, user_id: userId } : null
}
