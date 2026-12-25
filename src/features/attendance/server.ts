import { isIsoDate, type Failure } from '@/features/common/contract'
import type { ListPage } from '@/features/list/contract'
import { isEnrolled, verifyFace } from '@/features/face/server'
import { activeLeave, leaveBlockMessage } from '@/features/leave/server'
import { holidayName } from '@/features/holidays/server'
import { shiftOn, workRuleOf } from '@/features/shifts/rules'
import { dayOffLabel, isWorkDay, workDaysOn } from '@/features/shifts/work-days'
import { getSettings } from '@/features/attendance/config'
import type { Outside, Requested } from '@/features/review/contract'
import { addRequest, forgottenCheckOut, submissions, waitingClosing, waitingOpening } from '@/features/review/requests'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { addDays, minutesSince, shiftDate, toMinutes, workHours, type Hours, type ShiftTimes } from './hours'
import { periodAt, periodOf, weeklyDaysOff } from './month'
import { MAX_ACCURACY_M, OPEN_WINDOW_MS, distanceMeters, type AttendanceRecord, type MonthContext, type AttendanceRow, type Period, type PhotoKind, type Position, type ReportKind, type TodayStatus, type WorkLocation } from './contract'

// Runs inside the Db Durable Object. Every function takes the current time so tests can control it.
// Durable Object SQL is synchronous, so each check-then-write below is atomic (no `await` in between).

type RecordRow = Omit<AttendanceRecord, 'late' | 'check_in_photo' | 'check_out_photo'> & { late: number; check_in_photo: number; check_out_photo: number }
type Profile = { id: number; name: string; shift_name: string | null; start_time: string | null; end_time: string | null }

const RECORD_FROM = 'attendance LEFT JOIN locations ON locations.id = attendance.location_id'
const RECORD_COLUMNS = `attendance.id AS id, attendance.date, attendance.check_in_at, attendance.check_in_lat, attendance.check_in_lng, attendance.late,
  attendance.location_id, locations.name AS location_name, attendance.check_out_at, attendance.check_out_lat, attendance.check_out_lng,
  attendance.late_min, attendance.early_min, attendance.overtime_min,
  attendance.check_in_photo IS NOT NULL AS check_in_photo, attendance.check_out_photo IS NOT NULL AS check_out_photo,
  (SELECT note FROM work_reports WHERE attendance_id = attendance.id AND kind = 'start') AS report_start,
  (SELECT note FROM work_reports WHERE attendance_id = attendance.id AND kind = 'end') AS report_end`
const ATTENDANCE_LIST: ListSpec = {
  search: 'attendance.date',
  sort: { date: 'attendance.date', check_in_at: 'attendance.check_in_at', check_out_at: 'attendance.check_out_at', late: 'attendance.late' },
  defaultSort: '-date',
  facets: { status: { column: 'attendance.late', values: { late: 1, on_time: 0 } } },
}

const notEmployee: Failure = { error: 'Akun Anda belum terdaftar sebagai karyawan. Hubungi admin.', status: 403 }
const noShift: Failure = { error: 'Anda belum punya shift. Hubungi admin.', status: 403 }
const noLocation: Failure = { error: 'Anda belum ditugaskan di lokasi kerja. Hubungi admin.', status: 403 }

const toRecord = (row: RecordRow): AttendanceRecord => ({ ...row, late: row.late === 1, check_in_photo: row.check_in_photo === 1, check_out_photo: row.check_out_photo === 1 })

/** Local calendar date and minutes since midnight in `timeZone`. */
export function localTime(now: Date, timeZone: string): { date: string; minutes: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((part) => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/**
 * Late when the check-in is more than `tolerance` minutes after the shift start. A day shift compares on the same day, so
 * 20:30 against an 08:00 start is late. A shift that ends the next day (end before start) compares on a 24-hour circle, so
 * 01:00 against a 22:00 start is 3 hours late, not 21 hours early.
 */
export function isLate(minutes: number, shift: { start_time: string; end_time: string }, tolerance: number): boolean {
  const start = toMinutes(shift.start_time)
  const overnight = toMinutes(shift.end_time) < start
  const delta = overnight ? (((minutes - start + 720) % 1440) + 1440) % 1440 - 720 : minutes - start
  return delta > tolerance
}

export function profileOf(sql: SqlStorage, userId: number): Profile | null {
  return sql.exec<Profile>(`SELECT employees.id, employees.name, shifts.name AS shift_name, shifts.start_time, shifts.end_time
    FROM employees LEFT JOIN shifts ON shifts.id = employees.shift_id WHERE employees.user_id = ?`, userId).toArray()[0] ?? null
}

/** The hours of the employee's current shift, or null without one. */
export const shiftOf = (profile: Profile | null): ShiftTimes | null => profile?.start_time ? { start_time: profile.start_time, end_time: profile.end_time! } : null

/**
 * The hours a row was recorded under, so a later change of the shift (or of the employee's shift) does not rewrite it. Rows from
 * before migration absensi_0009 do not know them and use the shift the employee had on that date.
 */
export function recordedShift(sql: SqlStorage, attendanceId: number, userId: number): ShiftTimes | null {
  const row = sql.exec<{ date: string; shift_start: string | null; shift_end: string | null }>('SELECT date, shift_start, shift_end FROM attendance WHERE id = ?', attendanceId).one()
  return row.shift_start && row.shift_end ? { start_time: row.shift_start, end_time: row.shift_end } : shiftOn(sql, userId, row.date)
}

export function locationsOf(sql: SqlStorage, employeeId: number): WorkLocation[] {
  return sql.exec<WorkLocation>(`SELECT locations.id, locations.name, locations.latitude, locations.longitude, locations.radius_m
    FROM employee_locations JOIN locations ON locations.id = employee_locations.location_id WHERE employee_locations.employee_id = ? ORDER BY locations.name`, employeeId).toArray()
}

type Place = { location: WorkLocation; distance: number }

/**
 * What becomes of a punch at `position`, measured against the nearest assigned location: recorded (`ask` false), sent to an admin
 * (outside its radius, with a reason, when the setting allows it), or refused. A weak fix is always refused: it proves nothing either way.
 */
export function admit(sql: SqlStorage, locations: WorkLocation[], position: Position, outside: Outside | null): Place & { ask: boolean } | Failure {
  const place = nearestPlace(locations, position)
  if ('error' in place) return place
  if (place.distance <= place.location.radius_m) return { ...place, ask: false }
  if (outside && getSettings(sql).allow_outside) return { ...place, ask: true }
  return { error: `Anda di luar radius lokasi kerja. Terdekat: ${place.location.name}, ${Math.round(place.distance)} m dari titik (radius ${place.location.radius_m} m).`, status: 403 }
}

/** The assigned location nearest to the position, or a failure when the fix is too weak to say. */
export function nearestPlace(locations: WorkLocation[], position: Position): Place | Failure {
  if (position.accuracy !== null && position.accuracy > MAX_ACCURACY_M) return { error: `Sinyal GPS terlalu lemah (akurasi ${Math.round(position.accuracy)} m). Pindah ke tempat terbuka lalu coba lagi.`, status: 422 }
  return locations.map((location) => ({ location, distance: distanceMeters(position, location) })).sort((a, b) => a.distance - b.distance)[0]!
}

function recordById(sql: SqlStorage, id: number): AttendanceRecord {
  return toRecord(sql.exec<RecordRow>(`SELECT ${RECORD_COLUMNS} FROM ${RECORD_FROM} WHERE attendance.id = ?`, id).one())
}

function currentRecord(sql: SqlStorage, userId: number, date: string, now: Date): AttendanceRecord | null {
  const since = new Date(now.getTime() - OPEN_WINDOW_MS).toISOString()
  const row = sql.exec<RecordRow>(`SELECT ${RECORD_COLUMNS} FROM ${RECORD_FROM} WHERE attendance.user_id = ? AND attendance.check_out_at IS NULL AND attendance.check_in_at >= ?
      ORDER BY attendance.check_in_at DESC LIMIT 1`, userId, since).toArray()[0]
    ?? sql.exec<RecordRow>(`SELECT ${RECORD_COLUMNS} FROM ${RECORD_FROM} WHERE attendance.user_id = ? AND attendance.date = ?`, userId, date).toArray()[0]
  return row ? toRecord(row) : null
}

/** The attendance dated `date`, if it was closed less than 12 hours ago. */
function closedShift(sql: SqlStorage, userId: number, date: string, now: Date): TodayStatus['previous'] {
  return sql.exec<{ date: string; check_in_at: string; check_out_at: string }>('SELECT date, check_in_at, check_out_at FROM attendance WHERE user_id = ? AND date = ? AND check_out_at >= ?',
    userId, date, new Date(now.getTime() - 12 * 3_600_000).toISOString()).toArray()[0] ?? null
}

export function getToday(sql: SqlStorage, userId: number, now: Date): TodayStatus {
  const settings = getSettings(sql)
  const { date, minutes } = localTime(now, settings.timezone)
  const profile = profileOf(sql, userId)
  // Around midnight the shift may belong to yesterday or tomorrow (`shiftDate`): the record, leave, and day off of that day count.
  const workDate = shiftDate(date, minutes, shiftOf(profile))
  const base = { date, work_date: workDate, day_off: dayOffName(sql, userId, workDate), late_tolerance_min: settings.late_tolerance_min, timezone: settings.timezone, allow_photo_upload: settings.allow_photo_upload, allow_outside: settings.allow_outside }
  if (!profile) return { ...base, employee: null, record: null, record_day_off: false, previous: null, leave: null, face: { required: settings.require_face, enrolled: false }, waiting: { check_in: null, check_out: null }, forgotten: null, submissions: [] }
  const record = currentRecord(sql, userId, workDate, now)
  return {
    ...base,
    employee: {
      name: profile.name,
      shift: profile.shift_name ? { name: profile.shift_name, start_time: profile.start_time!, end_time: profile.end_time! } : null,
      locations: locationsOf(sql, profile.id),
    },
    record,
    record_day_off: record !== null && dayOffName(sql, userId, record.date) !== null,
    previous: record ? null : closedShift(sql, userId, addDays(workDate, -1), now),
    leave: activeLeave(sql, userId, workDate),
    face: { required: settings.require_face, enrolled: isEnrolled(sql, userId) },
    waiting: { check_in: record ? null : waitingOpening(sql, userId, 'check-in', workDate, now), check_out: record && !record.check_out_at ? waitingClosing(sql, 'attendance_id', record.id) : null },
    forgotten: forgottenCheckOut(sql, userId, now),
    submissions: submissions(sql, userId, now),
  }
}

/** Why the employee does not have to work on `date`: the holiday's name, or the weekday their shift did not work then. Null on a work day. */
export const dayOffName = (sql: SqlStorage, userId: number, date: string): string | null =>
  holidayName(sql, date) ?? (isWorkDay(workDaysOn(workRuleOf(sql, userId), date), date) ? null : dayOffLabel(date))

/**
 * The late flag and work-time minutes of the employee's row dated `date` for the hours in `shift`. `outAt` is null while the check-in is open.
 * A day off (`dayOffName`) is never late, and the whole stay counts as overtime.
 */
export function evaluate(sql: SqlStorage, userId: number, shift: ShiftTimes | null, date: string, inAt: Date, outAt: Date | null): Hours & { late: boolean; day_off: boolean } {
  const settings = getSettings(sql)
  const dayOff = dayOffName(sql, userId, date) !== null
  const minutesOf = (at: Date) => { const local = localTime(at, settings.timezone); return minutesSince(date, local.date, local.minutes) }
  const inMinutes = minutesOf(inAt)
  const hours = workHours({ shift, dayOff, inMinutes, outMinutes: outAt ? minutesOf(outAt) : null })
  return { ...hours, day_off: dayOff, late: !dayOff && shift !== null && isLate(inMinutes, shift, settings.late_tolerance_min) }
}

/** One punch as it is stored. `photo` is an R2 key; `face` the distance to the enrolled face, when it was verified. */
export type PunchFacts = { at: Date; latitude: number; longitude: number; photo: string; face: number | null }

/** Writes a check-in: now, or later with its original time when an admin approves it (features/review). */
export function insertAttendance(sql: SqlStorage, input: PunchFacts & { userId: number; date: string; locationId: number | null; shift: ShiftTimes | null }): number {
  const hours = evaluate(sql, input.userId, input.shift, input.date, input.at, null)
  return sql.exec<{ id: number }>(`INSERT INTO attendance (user_id, date, location_id, check_in_at, check_in_lat, check_in_lng, check_in_photo, check_in_face, late, late_min, shift_start, shift_end)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, input.userId, input.date, input.locationId, input.at.toISOString(), input.latitude, input.longitude, input.photo, input.face,
    hours.late ? 1 : 0, hours.late_min, input.shift?.start_time ?? null, input.shift?.end_time ?? null).one().id
}

/** Writes the check-out of a row, with the minutes that follow from the hours the row was recorded under. */
export function closeAttendance(sql: SqlStorage, id: number, punch: PunchFacts): void {
  const row = sql.exec<{ user_id: number; date: string; check_in_at: string }>('SELECT user_id, date, check_in_at FROM attendance WHERE id = ?', id).one()
  const hours = evaluate(sql, row.user_id, recordedShift(sql, id, row.user_id), row.date, new Date(row.check_in_at), punch.at)
  sql.exec('UPDATE attendance SET check_out_at = ?, check_out_lat = ?, check_out_lng = ?, check_out_photo = ?, check_out_face = ?, early_min = ?, overtime_min = ? WHERE id = ?',
    punch.at.toISOString(), punch.latitude, punch.longitude, punch.photo, punch.face, hours.early_min, hours.overtime_min, id)
}

/**
 * `photoKey` is the R2 key of the selfie, already stored by the caller. `face` is the descriptor the browser computed from the
 * selfie; it is checked only when the admin setting requires face verification. With `outside` a punch outside every radius is
 * sent to an admin instead of being refused.
 */
export function checkIn(sql: SqlStorage, userId: number, position: Position, photoKey: string, now: Date, face?: unknown, outside: Outside | null = null): AttendanceRecord | Requested | Failure {
  const profile = profileOf(sql, userId)
  if (!profile) return notEmployee
  const shift = shiftOf(profile)
  if (!shift) return noShift
  const locations = locationsOf(sql, profile.id)
  if (!locations.length) return noLocation
  const settings = getSettings(sql)
  const local = localTime(now, settings.timezone)
  const date = shiftDate(local.date, local.minutes, shift)
  const leave = activeLeave(sql, userId, date)
  if (leave) return { error: leaveBlockMessage(leave), status: 409 }
  const existing = currentRecord(sql, userId, date, now)
  if (existing) return existing.check_out_at ? { error: 'Anda sudah check-in dan check-out hari ini.', status: 409 } : { error: 'Anda sudah check-in. Lakukan check-out terlebih dahulu.', status: 409 }
  if (waitingOpening(sql, userId, 'check-in', date, now)) return { error: 'Check-in Anda sudah dikirim dan menunggu persetujuan admin.', status: 409 }
  const place = admit(sql, locations, position, outside)
  if ('error' in place) return place
  const verified = settings.require_face ? verifyFace(sql, userId, face) : null
  if (verified && 'error' in verified) return verified
  if (place.ask) return addRequest(sql, { userId, kind: 'check-in', date, now, position, place, outside, photo: photoKey, face: verified?.distance ?? null, shift })
  return recordById(sql, insertAttendance(sql, { userId, date, locationId: place.location.id, shift, at: now, latitude: position.latitude, longitude: position.longitude, photo: photoKey, face: verified?.distance ?? null }))
}

/** Closes the open check-in. While that check-in itself waits for an admin, the check-out is sent after it, wherever it happens: there is no row to close yet. */
export function checkOut(sql: SqlStorage, userId: number, position: Position, photoKey: string, now: Date, face?: unknown, outside: Outside | null = null): AttendanceRecord | Requested | Failure {
  const profile = profileOf(sql, userId)
  if (!profile) return notEmployee
  const locations = locationsOf(sql, profile.id)
  if (!locations.length) return noLocation
  const settings = getSettings(sql)
  const { date } = localTime(now, settings.timezone)
  const current = currentRecord(sql, userId, date, now)
  const opening = current && !current.check_out_at ? null : waitingOpening(sql, userId, 'check-in', date, now)
  if (opening?.closing || (current && !current.check_out_at && waitingClosing(sql, 'attendance_id', current.id))) return { error: 'Check-out Anda sudah dikirim dan menunggu persetujuan admin.', status: 409 }
  if (!opening && !current) return { error: 'Anda belum check-in hari ini.', status: 409 }
  if (!opening && current?.check_out_at) return { error: 'Anda sudah check-out hari ini.', status: 409 }
  const place = opening ? nearestPlace(locations, position) : admit(sql, locations, position, outside)
  if ('error' in place) return place
  const verified = settings.require_face ? verifyFace(sql, userId, face) : null
  if (verified && 'error' in verified) return verified
  const request = { userId, kind: 'check-out', now, position, place, outside, photo: photoKey, face: verified?.distance ?? null } as const
  if (opening) return addRequest(sql, { ...request, date: opening.date, opensId: opening.id })
  if ('ask' in place && place.ask) return addRequest(sql, { ...request, date: current!.date, attendanceId: current!.id })
  closeAttendance(sql, current!.id, { at: now, latitude: position.latitude, longitude: position.longitude, photo: photoKey, face: verified?.distance ?? null })
  return recordById(sql, current!.id)
}

/** The caller's own history. `search` is the raw query string (q matches the date, e.g. `2026-11`; sort, page, size, status), plus `from` and `to` (local dates; ignored when malformed). */
export function listMyAttendance(sql: SqlStorage, userId: number, search: string): ListPage<AttendanceRow> {
  const query = new URLSearchParams(search)
  const from = query.get('from'); const to = query.get('to')
  const bounds = [isIsoDate(from) ? { sql: ' AND attendance.date >= ?', value: from } : null, isIsoDate(to) ? { sql: ' AND attendance.date <= ?', value: to } : null].filter((bound) => bound !== null)
  const page = listPage<RecordRow>(sql, RECORD_FROM, RECORD_COLUMNS, ATTENDANCE_LIST, parseListQuery(query, ATTENDANCE_LIST),
    { where: `attendance.user_id = ?${bounds.map((bound) => bound.sql).join('')}`, params: [userId, ...bounds.map((bound) => bound.value)] })
  return { items: page.items.map((row) => ({ id: row.id, date: row.date, check_in_at: row.check_in_at, check_out_at: row.check_out_at, late: row.late === 1, location_name: row.location_name,
    check_in_photo: row.check_in_photo === 1, check_out_photo: row.check_out_photo === 1, report_start: row.report_start, report_end: row.report_end,
    late_min: row.late_min, early_min: row.early_min, overtime_min: row.overtime_min })), total: page.total }
}

/**
 * First date an employee is expected to have attendance. `joined_on` alone is not enough: someone who joined years before the app
 * was introduced has no attendance for those years.
 */
export function startDate(employee: { first: string | null; created_at: string; joined_on: string | null }, timezone: string): string {
  const created = localTime(new Date(employee.created_at), timezone).date
  const start = employee.first !== null && employee.first < created ? employee.first : created
  return employee.joined_on !== null && employee.joined_on > start ? employee.joined_on : start
}

/** Listed holidays of a period. */
export const periodHolidays = (sql: SqlStorage, { from, to }: Period): MonthContext['holidays'] =>
  sql.exec<{ date: string; name: string }>('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ? ORDER BY date', from, to).toArray().map(({ date, name }) => ({ date, name }))

/** Holidays, approved leave, and the start date the history page needs to fill in the days without attendance of the period that closes in `requested` (`YYYY-MM`; default: the one running today). */
export function monthContext(sql: SqlStorage, userId: number, requested: string | undefined, now: Date): MonthContext {
  const { timezone, period_end_day: endDay } = getSettings(sql)
  const today = localTime(now, timezone).date
  const current = periodAt(today, endDay)
  const period = requested === undefined ? current : periodOf(requested, endDay)
  const { from, to } = period
  const profile = sql.exec<{ joined_on: string | null; created_at: string }>('SELECT joined_on, created_at FROM employees WHERE user_id = ?', userId).toArray()[0]
  if (!profile) return { ...period, current: current.month, today, since: null, days_off: [], holidays: [], leave: [], waiting: [] }
  const first = sql.exec<{ date: string | null }>('SELECT min(date) AS date FROM attendance WHERE user_id = ?', userId).one().date
  const since = startDate({ ...profile, first }, timezone)
  return {
    ...period, current: current.month, today, since,
    days_off: weeklyDaysOff(workRuleOf(sql, userId), period),
    holidays: periodHolidays(sql, period),
    leave: sql.exec<MonthContext['leave'][number]>(`SELECT type, start_date, end_date FROM leave_requests WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? ORDER BY start_date`, userId, to, from)
      .toArray().map(({ type, start_date, end_date }) => ({ type, start_date, end_date })),
    waiting: sql.exec<{ date: string }>("SELECT date FROM punch_requests WHERE user_id = ? AND kind = 'check-in' AND status = 'pending' AND date BETWEEN ? AND ? ORDER BY date", userId, from, to).toArray().map(({ date }) => date),
  }
}

/** Sends a work report for the open check-in. Optional for the employee; one per kind, and only before check-out. */
export function saveReport(sql: SqlStorage, userId: number, kind: ReportKind, note: string, photoKey: string, now: Date): AttendanceRecord | Failure {
  if (!profileOf(sql, userId)) return notEmployee
  const { date } = localTime(now, getSettings(sql).timezone)
  const current = currentRecord(sql, userId, date, now)
  if (!current) return { error: 'Anda belum check-in hari ini.', status: 409 }
  if (current.check_out_at) return { error: 'Anda sudah check-out. Kirim laporan kerja sebelum check-out.', status: 409 }
  if (sql.exec('SELECT 1 FROM work_reports WHERE attendance_id = ? AND kind = ?', current.id, kind).toArray().length) return { error: `Laporan ${kind === 'start' ? 'awal' : 'akhir'} sudah dikirim.`, status: 409 }
  sql.exec('INSERT INTO work_reports (attendance_id, kind, photo, note) VALUES (?, ?, ?, ?)', current.id, kind, photoKey, note)
  return recordById(sql, current.id)
}

/** R2 key of a stored image of an attendance row, or null when the row, the image, or the permission is missing. Owners and admins may read it. */
export function photoKey(sql: SqlStorage, viewer: { id: number; admin: boolean }, attendanceId: number, kind: PhotoKind): string | null {
  const row = kind === 'in' || kind === 'out'
    ? sql.exec<{ user_id: number; key: string | null }>(`SELECT user_id, check_${kind}_photo AS key FROM attendance WHERE id = ?`, attendanceId).toArray()[0]
    : sql.exec<{ user_id: number; key: string | null }>(`SELECT attendance.user_id AS user_id, work_reports.photo AS key FROM work_reports JOIN attendance ON attendance.id = work_reports.attendance_id
        WHERE work_reports.attendance_id = ? AND work_reports.kind = ?`, attendanceId, kind === 'report-start' ? 'start' : 'end').toArray()[0]
  return row && row.key && (viewer.admin || row.user_id === viewer.id) ? row.key : null
}
