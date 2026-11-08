import { plainObject } from '@/features/common/contract'
import type { Timezone } from '@/features/settings/contract'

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
}

/** One row of the history list. */
export type AttendanceRow = Pick<AttendanceRecord, 'id' | 'date' | 'check_in_at' | 'check_out_at' | 'late' | 'location_name' | 'check_in_photo' | 'check_out_photo'>

export type TodayStatus = {
  /** Null when the account has no employee profile (admins, or a member the admin has not set up). */
  employee: null | {
    name: string
    shift: { name: string; start_time: string; end_time: string } | null
    locations: WorkLocation[]
  }
  /** Today's local date. */
  date: string
  /** The open check-in if there is one (it may have started before midnight on an overnight shift), otherwise today's record. */
  record: AttendanceRecord | null
  late_tolerance_min: number
  timezone: Timezone
  /** Whether the selfie dialog may offer picking a photo besides the live camera (admin setting). */
  allow_photo_upload: boolean
}

export type Position = { latitude: number; longitude: number; /** Meters, from the browser; null when unknown. */ accuracy: number | null }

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
