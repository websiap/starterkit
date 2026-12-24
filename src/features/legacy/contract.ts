import { isIsoDate, plainObject } from '@/features/common/contract'
import type { LeaveStatus, LeaveType } from '@/features/leave/contract'

// Shared by the import script and the server: no React, Hono, or database imports.
// The one-time import from the old PHP/MySQL app (zaduna-absen). The script converts the dump into these batches; the server
// validates every row again, because a batch is just JSON and the bridge that delivers it is not trusted to have checked it.
// The demo data (scripts/demo-data.ts) goes in through the same batches.

export const IMPORT_BATCH_MAX = 400

export type ImportShift = { name: string; start_time: string; end_time: string }
export type ImportLocation = { name: string; latitude: number; longitude: number; radius_m: number }
export type ImportHoliday = { date: string; name: string }
export type ImportUser = {
  username: string
  /** The old bcrypt hash (`$2y$…`). The first successful login replaces it with a PBKDF2 hash. Null for a former employee with no account in the old app. */
  password_hash: string | null
  /** False for former employees: their history is kept, but they cannot log in. */
  active: boolean
  role: 'admin' | 'member'
  name: string
  position: string
  /** Shift and work locations by name. Ignored for admins. */
  shift: string | null
  locations: string[]
  /** Not in the old app; the demo data sets them. */
  phone?: string
  joined_on?: string
}
export type ImportAttendance = {
  username: string; date: string; location: string | null
  check_in_at: string; check_in_lat: number | null; check_in_lng: number | null
  check_out_at: string | null; check_out_lat: number | null; check_out_lng: number | null
  late: boolean; late_min: number; early_min: number; overtime_min: number
  /** The hours the minutes were computed with (`HH:MM`); null when the old row had none. */
  shift_start: string | null; shift_end: string | null
}
export type ImportOvertime = {
  username: string; date: string; instruction: string; detail: string
  start_at: string | null; start_lat: number | null; start_lng: number | null
  end_at: string | null; end_lat: number | null; end_lng: number | null
}
/** Not in the old app; used by the demo data. */
export type ImportLeave = {
  username: string; type: LeaveType; start_date: string; end_date: string; reason: string; status: LeaveStatus
  created_at: string; decided_at: string | null
}

export type ImportBatch =
  | { kind: 'master'; shifts: ImportShift[]; locations: ImportLocation[]; holidays: ImportHoliday[] }
  | { kind: 'users'; users: ImportUser[] }
  | { kind: 'attendance'; rows: ImportAttendance[] }
  | { kind: 'overtime'; rows: ImportOvertime[] }
  | { kind: 'leave'; rows: ImportLeave[] }

export type ImportResult = { kind: ImportBatch['kind']; created: number; skipped: number; problems: string[] }

export const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/
export const USERNAME = /^[a-z0-9_-]{3,40}$/
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
export const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/

/** The array under `key` of a batch, or null when it is missing, not an array, or longer than a batch may be. */
export function batchRows(value: unknown, key: string): Record<string, unknown>[] | null {
  const rows = plainObject(value)?.[key]
  return Array.isArray(rows) && rows.length <= IMPORT_BATCH_MAX && rows.every((row) => plainObject(row)) ? rows as Record<string, unknown>[] : null
}

export const isInstant = (value: unknown): value is string => typeof value === 'string' && INSTANT.test(value) && !Number.isNaN(Date.parse(value))
export const isCoordinate = (value: unknown, limit: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
export { isIsoDate }
