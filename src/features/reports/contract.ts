import type { OutsideReason, PunchKind } from '@/features/review/contract'
import { isId, isIsoDate, plainObject, text } from '@/features/common/contract'
import type { ReportKind } from '@/features/attendance/contract'
import type { LeaveType } from '@/features/leave/contract'
import type { Period } from '@/features/attendance/contract'
import type { Hours } from '@/features/attendance/hours'
import type { Timezone } from '@/features/common/time'

// Shared by client and server: no React, Hono, or database imports.

export type DashboardSummary = {
  /** Today's local date, and the zone it was computed in. */
  date: string
  timezone: Timezone
  /** The dates of the check-ins counted in `present` (and always `date`): around midnight a shift may belong to yesterday or tomorrow. */
  from: string
  to: string
  /** Why today is a day off for everyone (a holiday's name, or a weekday no active employee's shift works), or null. */
  day_off: string | null
  /** Active employees, each in exactly one of `present`, `waiting`, `off`, `on_leave`, and `absent`. */
  total: number
  present: number
  /** Subset of `present`. */
  late: number
  /** Subset of `present`: checked in, not out yet. */
  still_in: number
  /** Checked in outside the work area; an admin has not decided yet. */
  waiting: number
  on_leave: number
  /** Not present, because the day of their shift is a day off. */
  off: number
  absent: number
  pending_leave: number
  /** Things on the page Perlu dicek. */
  review: number
  /** The first employees who have neither checked in nor an approved leave, on a day they have to work. */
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
  /** An admin added it and it holds nothing of the employee's own, so it can be deleted. */
  manual: boolean
}

/** One employee's monthly period. Days are counted like on the employee's own history page. */
export type RecapRow = {
  user_id: number
  username: string
  name: string
  position: string
  active: boolean
  /** Days up to today (from the employee's start) that are not a day off (a holiday, or a weekday the shift does not work); today counts once it has attendance or leave. */
  work_days: number
  /** Days with attendance, on work days and days off. */
  present: number
  /** Subset of `present`. */
  present_day_off: number
  /** Days flagged late, and their minutes. Minutes within the tolerance are not counted. */
  late: number
  late_min: number
  early_min: number
  /** Check-ins that can no longer be checked out (older than the open window). */
  no_check_out: number
  /** Approved leave on work days without attendance. */
  leave: Record<LeaveType, number>
  /** Past work days with neither attendance nor leave. */
  missing: number
  overtime_min: number
  /** Finished "lembur insidental" sessions; kept apart from `overtime_min`, which may overlap them. */
  incidental_min: number
  /** Incidental sessions never finished (older than the open window). They add nothing to `incidental_min` until an admin fills in the end. */
  incidental_open: number
}
export type MonthRecap = Period & { /** The month of the period today falls in. */ current: string; /** Today's local date. */ today: string; rows: RecapRow[] }

/** What a row says about the day, apart from its times. */
export type Outcome = Hours & { late: boolean }
export type RecomputeChange = { id: number; name: string; date: string; before: Outcome; after: Outcome }
/** The rows of a period whose stored outcome no longer follows from today's holidays and work days. */
export type RecomputePreview = Period & { changes: RecomputeChange[] }

/** A row an admin had added and then deleted. */
export type Deletion = { id: number; date: string; name: string; check_in_at: string; check_out_at: string | null; admin: string | null; note: string; created_at: string }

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
  /** See `ReportRow`. */
  manual: boolean
  /** The punches of this row that were made outside the work area and approved by an admin. */
  approvals: { id: number; kind: PunchKind; reason: OutsideReason | null; note: string; decided_by: string | null; decided_at: string }[]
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
export const isLocalDateTime = (value: unknown): value is string => typeof value === 'string' && LOCAL_DATETIME.test(value) && isIsoDate(value.slice(0, 10))

export const parseReason = (value: unknown): string | null => text(value, CORRECTION_NOTE_MAX, true)

export function parseCorrection(value: unknown): CorrectionFields | null {
  const input = plainObject(value)
  if (!input) return null
  const note = parseReason(input.note)
  const { check_in, check_out } = input
  if (!note || !isLocalDateTime(check_in) || (check_out !== null && !isLocalDateTime(check_out))) return null
  return { check_in, check_out, note }
}

export function parseNewCorrection(value: unknown): NewCorrection | null {
  const fields = parseCorrection(value)
  const userId = plainObject(value)?.user_id
  return fields && isId(userId) ? { ...fields, user_id: userId } : null
}
