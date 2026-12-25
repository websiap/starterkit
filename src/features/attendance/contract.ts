import { plainObject } from '@/features/common/contract'
import type { Holiday } from '@/features/holidays/contract'
import type { LeaveType } from '@/features/leave/contract'
import type { Submission, WaitingOpening } from '@/features/review/contract'
import type { SettingsMap } from '@/features/settings/contract'
import type { Timezone } from '@/features/common/time'

// Shared by client and server: no React, Hono, or database imports.

export type WorkLocation = { id: number; name: string; latitude: number; longitude: number; radius_m: number }

export type AttendanceRecord = {
  id: number
  /** Local date (app timezone) the check-in belongs to, YYYY-MM-DD. */
  date: string
  check_in_at: string
  check_in_lat: number
  check_in_lng: number
  late: boolean
  location_id: number | null
  location_name: string | null
  check_out_at: string | null
  check_out_lat: number | null
  check_out_lng: number | null
  /** Whether a selfie is stored. The image itself is served at `/api/attendance/:id/in` and `/out`. */
  check_in_photo: boolean
  check_out_photo: boolean
  /** The optional work reports: the note when one was sent (an empty string means no note), null when none. Photos are served at `/api/attendance/:id/report-start` and `/report-end`. */
  report_start: string | null
  report_end: string | null
  /** Minutes stored with the row (see hours.ts). */
  late_min: number
  early_min: number
  overtime_min: number
}

/** One row of the history list. */
export type AttendanceRow = Pick<AttendanceRecord, 'id' | 'date' | 'check_in_at' | 'check_out_at' | 'late' | 'location_name' | 'check_in_photo' | 'check_out_photo' | 'report_start' | 'report_end' | 'late_min' | 'early_min' | 'overtime_min'>

export type TodayStatus = {
  /** Null when the account has no employee profile (admins, or a member the admin has not set up). */
  employee: null | {
    name: string
    shift: { name: string; start_time: string; end_time: string } | null
    locations: WorkLocation[]
  }
  /** Today's local date. */
  date: string
  /** The date a check-in now belongs to: yesterday's or tomorrow's around midnight, when that day's shift is the one on. */
  work_date: string
  /** The open check-in if there is one (it may have started before midnight on an overnight shift), otherwise today's record. */
  record: AttendanceRecord | null
  late_tolerance_min: number
  timezone: Timezone
  /** Why today is a day off (a holiday's name, or the weekday the shift does not work, `Hari Minggu`), or null on a work day. Nothing is late then, and the whole stay counts as overtime. */
  day_off: string | null
  /** The same for the date of `record`, which may be yesterday's or tomorrow's. False without a record. */
  record_day_off: boolean
  /** Without a `record`: the attendance of the day before `work_date` if it was closed in the last 12 hours, so someone who just finished a night shift sees that it is complete. */
  previous: { date: string; check_in_at: string; check_out_at: string } | null
  /** Approved leave covering today. Check-in is refused while it lasts. */
  leave: { type: LeaveType; end_date: string } | null
  /** Face verification: whether punches must match the enrolled face (admin setting), and whether this employee has enrolled one. */
  face: { required: boolean; enrolled: boolean }
  /** Whether the selfie dialog may offer picking a photo besides the live camera (admin setting). */
  allow_photo_upload: boolean
  /** Whether a punch outside every radius may be sent to an admin with a reason (admin setting) instead of being refused. */
  allow_outside: boolean
  /** Punches that wait for an admin: a check-in without a `record` yet (with the check-out sent after it), and the check-out of `record`. */
  waiting: { check_in: WaitingOpening | null; check_out: { id: number; at: string } | null }
  /** A check-in of the last week that was never closed and that no report was sent about. */
  forgotten: { date: string; check_in_at: string } | null
  /** What the employee sent to the admin in the last week, newest first. */
  submissions: Submission[]
}

/** `YYYY-MM`, as the history page keeps it in the URL. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * The days counted as one month. `month` (`YYYY-MM`) is the month it closes in: with an end day of 24, December 2026 is
 * 25 November to 24 December. Without an end day it is the calendar month. Made by `periodOf` (month.ts).
 */
export type Period = { month: string; from: string; to: string }

/** What the history page needs, besides the period's attendance rows, to show every day of it. */
export type MonthContext = Period & {
  /** The month of the period today falls in. */
  current: string
  /** Today's local date. Later days are not shown, and today is not called missing while it is still running. */
  today: string
  /**
   * First date the employee is expected to have attendance: the earliest attendance row or, without one, the day the profile was
   * created; never before `joined_on`. Null without an employee profile. Earlier days are not listed.
   */
  since: string | null
  /** Dates of the period on which the employee's shift does not work, by the work days that applied then. */
  days_off: string[]
  /** Listed holidays of the period. */
  holidays: Holiday[]
  /** The employee's approved leave overlapping the period. */
  leave: { type: LeaveType; start_date: string; end_date: string }[]
  /** Dates of the period with a check-in that waits for an admin. */
  waiting: string[]
}

export type Position = { latitude: number; longitude: number; /** Meters, from the browser; null when unknown. */ accuracy: number | null }

/** A check-in older than this is no longer "open": a forgotten check-out must not block tomorrow. Covers overnight shifts. */
export const OPEN_WINDOW_MS = 20 * 60 * 60 * 1000
/** Positions less accurate than this are refused, so a weak indoor fix cannot pass or fail a geofence by chance. */
export const MAX_ACCURACY_M = 200

export function parsePosition(value: unknown): Position | null {
  const input = plainObject(value)
  if (!input) return null
  const { latitude, longitude, accuracy = null } = input
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null
  if (accuracy !== null && (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0)) return null
  return { latitude, longitude, accuracy }
}

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (degrees: number) => degrees * Math.PI / 180
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export type ReportKind = 'start' | 'end'
export const REPORT_NOTE_MAX = 500

/** The kinds of stored image an attendance row can have; each is served at `/api/attendance/:id/<kind>`. */
export const PHOTO_KINDS = ['in', 'out', 'report-start', 'report-end'] as const
export type PhotoKind = (typeof PHOTO_KINDS)[number]

/** The attendance settings in one object, as the server code and the admin screens use them. */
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
  /** Whether a punch outside every radius may be sent to an admin (features/review) instead of being refused. On by default. */
  allow_outside: boolean
  /** Last day of the monthly period (1–28), or 0 for the end of the month. */
  period_end_day: number
}

/** `period_end_day` from the saved setting: `last` or a day. */
export const endDayOf = (value: string) => (value === 'last' ? 0 : Number(value))

/** `Settings` from the admin settings listing (`GET /api/admin/settings`). A value that is missing falls back to the default. */
export function settingsFromListing(listing: SettingsMap): Settings {
  const value = <T,>(key: string, fallback: T) => {
    const state = listing[key]
    return state && 'value' in state ? (state.value as T) : fallback
  }
  return {
    late_tolerance_min: value('attendance.lateToleranceMin', 15),
    timezone: value<Timezone>('attendance.timezone', 'Asia/Jakarta'),
    allow_photo_upload: value('attendance.allowPhotoUpload', false),
    require_face: value('attendance.requireFace', false),
    allow_outside: value('attendance.allowOutside', true),
    period_end_day: endDayOf(value('attendance.periodEndDay', 'last')),
  }
}
