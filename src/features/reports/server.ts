import { OPEN_WINDOW_MS, distanceMeters } from '@/features/attendance/contract'
import { addDays, shiftDate } from '@/features/attendance/hours'
import { localTime } from '@/features/attendance/server'
import { isId, isIsoDate, type Failure } from '@/features/common/contract'
import { holidayName } from '@/features/holidays/server'
import type { ListPage } from '@/features/list/contract'
import { countReview, waitingCheckIns } from '@/features/review/server'
import { pastWorkDays } from '@/features/shifts/rules'
import { DEFAULT_WORK_DAYS, dayOffLabel, isWorkDay, workDaysOn } from '@/features/shifts/work-days'
import { getSettings } from '@/features/attendance/config'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { EXPORT_MAX_ROWS, type AuditEntry, type DashboardSummary, type ReportDetail, type ReportRow } from './contract'
import { toCsv } from './csv'

// Runs inside the Db Durable Object. Admin routes only.

const ABSENT_LIST_MAX = 50

type Punch = { user_id: number; date: string; check_in_at: string; check_out_at: string | null; late: number }

/**
 * The numbers for the dashboard, over the employees whose account is active. Each is looked at on their own work date, by the rules
 * of their home screen (`getToday`): at 01:00 someone on the 22:00 shift still belongs to yesterday, and an open check-in counts
 * whatever its date. Nobody is "not here yet" on a day off, and a day off wins over leave, as in `monthDays`.
 */
export function getDashboard(sql: SqlStorage, now: Date): DashboardSummary {
  const { timezone } = getSettings(sql)
  const { date, minutes } = localTime(now, timezone)
  const employees = sql.exec<{ user_id: number; name: string; shift: string | null; start_time: string | null; end_time: string | null; work_days: string | null }>(
    `SELECT employees.user_id, employees.name, shifts.name AS shift, shifts.start_time, shifts.end_time, shifts.work_days
    FROM employees JOIN users ON users.id = employees.user_id LEFT JOIN shifts ON shifts.id = employees.shift_id
    WHERE users.active = 1 ORDER BY shifts.start_time IS NULL, shifts.start_time, employees.name COLLATE NOCASE`).toArray()

  // A check-in still open (OPEN_WINDOW_MS) can be dated two days back: 04:30 yesterday for a shift that began the evening before.
  const openSince = new Date(now.getTime() - OPEN_WINDOW_MS).toISOString()
  const open = new Map<number, Punch>()
  const byDate = new Map<string, Punch>()
  for (const punch of sql.exec<Punch>('SELECT user_id, date, check_in_at, check_out_at, late FROM attendance WHERE date BETWEEN ? AND ?', addDays(date, -2), addDays(date, 1))) {
    byDate.set(`${punch.user_id} ${punch.date}`, punch)
    if (punch.check_out_at === null && punch.check_in_at >= openSince && punch.check_in_at > (open.get(punch.user_id)?.check_in_at ?? '')) open.set(punch.user_id, punch)
  }
  const leaves = sql.exec<{ user_id: number; start_date: string; end_date: string }>(
    `SELECT user_id, start_date, end_date FROM leave_requests WHERE status = 'approved' AND start_date <= ? AND end_date >= ?`, addDays(date, 1), addDays(date, -1)).toArray()
  const holidays = new Map([-1, 0, 1].map((offset) => addDays(date, offset)).map((day) => [day, holidayName(sql, day)]))
  const past = pastWorkDays(sql, addDays(date, -1))
  const waiting = waitingCheckIns(sql, addDays(date, -2), addDays(date, 1), now)
  const worksOn = (employee: { user_id: number; work_days: string | null }, day: string) =>
    isWorkDay(workDaysOn({ current: employee.work_days ?? DEFAULT_WORK_DAYS, past: past.get(employee.user_id) ?? [] }, day), day)
  const nobodyWorks = employees.length > 0 && !employees.some((employee) => worksOn(employee, date))

  const summary: DashboardSummary = {
    date, from: date, to: date, timezone, day_off: holidays.get(date) ?? (nobodyWorks ? dayOffLabel(date) : null), total: employees.length, present: 0, late: 0, still_in: 0, waiting: 0, on_leave: 0, off: 0, absent: 0,
    pending_leave: sql.exec<{ n: number }>(`SELECT count(*) AS n FROM leave_requests WHERE status = 'pending'`).one().n,
    review: countReview(sql, now),
    absent_list: [],
  }
  for (const employee of employees) {
    const { user_id, name, shift, start_time, end_time } = employee
    const workDate = shiftDate(date, minutes, start_time && end_time ? { start_time, end_time } : null)
    const punch = open.get(user_id) ?? byDate.get(`${user_id} ${workDate}`)
    if (punch) {
      summary.present++
      if (punch.late === 1) summary.late++
      if (punch.check_out_at === null) summary.still_in++
      if (punch.date < summary.from) summary.from = punch.date
      if (punch.date > summary.to) summary.to = punch.date
    } else if (waiting.some((request) => request.user_id === user_id && (request.open || request.date === workDate))) summary.waiting++
    else if (holidays.get(workDate) || !worksOn(employee, workDate)) summary.off++
    else if (leaves.some((leave) => leave.user_id === user_id && leave.start_date <= workDate && workDate <= leave.end_date)) summary.on_leave++
    else {
      summary.absent++
      if (summary.absent_list.length < ABSENT_LIST_MAX) summary.absent_list.push({ user_id, name, shift, start_time })
    }
  }
  return summary
}

type Row = Omit<ReportRow, 'late' | 'check_in_photo' | 'check_out_photo' | 'report_start' | 'report_end' | 'corrected' | 'manual'> & {
  late: number; check_in_photo: number; check_out_photo: number; report_start: number; report_end: number; corrected: number; manual: number
}

/**
 * A row an admin added and the employee never touched: no punch of theirs and no work report. Only such a row can be deleted.
 * The coordinates come first: they settle it for a real check-in without reading another table.
 */
export const IS_MANUAL = `(attendance.check_in_lat IS NULL AND attendance.check_out_lat IS NULL AND attendance.check_in_photo IS NULL AND attendance.check_out_photo IS NULL
  AND EXISTS (SELECT 1 FROM attendance_audit WHERE attendance_id = attendance.id AND before_in IS NULL) AND NOT EXISTS (SELECT 1 FROM work_reports WHERE attendance_id = attendance.id))`
const FROM = 'attendance JOIN users ON users.id = attendance.user_id JOIN employees ON employees.user_id = attendance.user_id LEFT JOIN shifts ON shifts.id = employees.shift_id LEFT JOIN locations ON locations.id = attendance.location_id'
// `attendance.id AS id` makes the list's tie-break `ORDER BY ..., id` unambiguous across the joined tables.
const COLUMNS = `attendance.id AS id, attendance.user_id, users.username, employees.name, shifts.name AS shift_name, attendance.date, attendance.check_in_at, attendance.check_out_at,
  attendance.late, attendance.late_min, attendance.early_min, attendance.overtime_min, locations.name AS location_name, attendance.check_in_photo IS NOT NULL AS check_in_photo, attendance.check_out_photo IS NOT NULL AS check_out_photo,
  EXISTS (SELECT 1 FROM work_reports WHERE attendance_id = attendance.id AND kind = 'start') AS report_start,
  EXISTS (SELECT 1 FROM work_reports WHERE attendance_id = attendance.id AND kind = 'end') AS report_end, attendance.corrected_at IS NOT NULL AS corrected, ${IS_MANUAL} AS manual`
const REPORT_LIST: ListSpec = {
  search: "(employees.name || ' ' || users.username)",
  sort: { date: 'attendance.date', name: 'employees.name COLLATE NOCASE', check_in_at: 'attendance.check_in_at', check_out_at: 'attendance.check_out_at', late: 'attendance.late' },
  defaultSort: '-date',
  facets: {
    status: { column: 'attendance.late', values: { late: 1, on_time: 0 } },
    punch: { column: '(attendance.check_out_at IS NOT NULL)', values: { open: 0, done: 1 } },
  },
}

/** Filters beyond the shared list parameters: `from` and `to` (local dates), `employee` (user id), `shift` (the employee's current shift; several ids separated by commas). Malformed values are ignored. */
function extraFilters(params: URLSearchParams): { where: string; params: SqlStorageValue[] } {
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const from = params.get('from'); const to = params.get('to')
  const employee = Number(params.get('employee'))
  const shifts = (params.get('shift') ?? '').split(',').map(Number).filter(isId).slice(0, 50)
  if (isIsoDate(from)) { where.push('attendance.date >= ?'); values.push(from) }
  if (isIsoDate(to)) { where.push('attendance.date <= ?'); values.push(to) }
  if (isId(employee)) { where.push('attendance.user_id = ?'); values.push(employee) }
  if (shifts.length) { where.push(`employees.shift_id IN (${shifts.map(() => '?').join(', ')})`); values.push(...shifts) }
  return { where: where.join(' AND ') || '1 = 1', params: values }
}

const toRow = (row: Row): ReportRow => ({ ...row, late: row.late === 1, check_in_photo: row.check_in_photo === 1, check_out_photo: row.check_out_photo === 1, report_start: row.report_start === 1, report_end: row.report_end === 1, corrected: row.corrected === 1, manual: row.manual === 1 })

/** `search` is the raw query string: q, sort, page, size, status, punch, from, to, employee, shift. */
export function listReports(sql: SqlStorage, search: string): ListPage<ReportRow> {
  const params = new URLSearchParams(search)
  const page = listPage<Row>(sql, FROM, COLUMNS, REPORT_LIST, parseListQuery(params, REPORT_LIST), extraFilters(params))
  return { items: page.items.map(toRow), total: page.total }
}

export function getReport(sql: SqlStorage, id: number): ReportDetail | Failure {
  const row = sql.exec<{
    id: number; date: string; user_id: number; username: string; name: string; position: string
    shift_name: string | null; start_time: string | null; end_time: string | null
    location_id: number | null; location_name: string | null; latitude: number | null; longitude: number | null; radius_m: number | null
    check_in_at: string; check_in_lat: number | null; check_in_lng: number | null; late: number; late_min: number; early_min: number; overtime_min: number
    check_out_at: string | null; check_out_lat: number | null; check_out_lng: number | null
    check_in_photo: number; check_out_photo: number; check_in_face: number | null; check_out_face: number | null; corrected_at: string | null; corrected_by: string | null; manual: number
  }>(`SELECT attendance.id, attendance.date, attendance.user_id, users.username, employees.name, employees.position, shifts.name AS shift_name, shifts.start_time, shifts.end_time,
      attendance.location_id, locations.name AS location_name, locations.latitude, locations.longitude, locations.radius_m,
      attendance.check_in_at, attendance.check_in_lat, attendance.check_in_lng, attendance.late, attendance.late_min, attendance.early_min, attendance.overtime_min, attendance.check_out_at, attendance.check_out_lat, attendance.check_out_lng,
      attendance.check_in_photo IS NOT NULL AS check_in_photo, attendance.check_out_photo IS NOT NULL AS check_out_photo, attendance.check_in_face, attendance.check_out_face, attendance.corrected_at, corrector.username AS corrected_by, ${IS_MANUAL} AS manual
    FROM ${FROM} LEFT JOIN users corrector ON corrector.id = attendance.corrected_by WHERE attendance.id = ?`, id).toArray()[0]
  if (!row) return { error: 'Data absensi tidak ditemukan.', status: 404 }
  const center = row.latitude !== null && row.longitude !== null ? { latitude: row.latitude, longitude: row.longitude } : null
  const away = (lat: number | null, lng: number | null) => center && lat !== null && lng !== null ? Math.round(distanceMeters({ latitude: lat, longitude: lng }, center)) : null
  return {
    id: row.id, date: row.date,
    employee: { user_id: row.user_id, name: row.name, username: row.username, position: row.position },
    shift: row.shift_name ? { name: row.shift_name, start_time: row.start_time!, end_time: row.end_time! } : null,
    location: row.location_id !== null ? { id: row.location_id, name: row.location_name!, latitude: row.latitude!, longitude: row.longitude!, radius_m: row.radius_m! } : null,
    check_in_at: row.check_in_at, check_in_lat: row.check_in_lat, check_in_lng: row.check_in_lng, check_in_distance_m: away(row.check_in_lat, row.check_in_lng),
    late: row.late === 1, late_min: row.late_min, early_min: row.early_min, overtime_min: row.overtime_min,
    check_out_at: row.check_out_at, check_out_lat: row.check_out_lat, check_out_lng: row.check_out_lng, check_out_distance_m: away(row.check_out_lat, row.check_out_lng),
    check_in_photo: row.check_in_photo === 1, check_out_photo: row.check_out_photo === 1, check_in_face: row.check_in_face, check_out_face: row.check_out_face,
    reports: sql.exec<ReportDetail['reports'][number]>('SELECT kind, note, created_at FROM work_reports WHERE attendance_id = ? ORDER BY kind DESC', id).toArray(),
    corrected_at: row.corrected_at, corrected_by: row.corrected_by, manual: row.manual === 1,
    approvals: sql.exec<ReportDetail['approvals'][number]>(`SELECT punch_requests.id, punch_requests.kind, punch_requests.reason, punch_requests.note, users.username AS decided_by, punch_requests.decided_at
      FROM punch_requests LEFT JOIN users ON users.id = punch_requests.decided_by WHERE punch_requests.attendance_id = ? AND punch_requests.status = 'approved' ORDER BY punch_requests.id`, id).toArray(),
    audit: sql.exec<AuditEntry>(`SELECT attendance_audit.id, attendance_audit.created_at, users.username AS admin, attendance_audit.note, attendance_audit.before_in, attendance_audit.before_out, attendance_audit.after_in, attendance_audit.after_out
      FROM attendance_audit LEFT JOIN users ON users.id = attendance_audit.admin_id WHERE attendance_audit.attendance_id = ? ORDER BY attendance_audit.id DESC`, id).toArray(),
  }
}

/** The filtered report as CSV (same filters as the list, oldest first), cut at EXPORT_MAX_ROWS. Times are wall-clock in the app timezone. */
export function exportCsv(sql: SqlStorage, search: string): { csv: string; truncated: boolean; from: string | null; to: string | null } {
  const { timezone } = getSettings(sql)
  const wall = (iso: string | null) => { if (!iso) return ''; const t = localTime(new Date(iso), timezone); return `${t.date} ${String(Math.floor(t.minutes / 60)).padStart(2, '0')}:${String(t.minutes % 60).padStart(2, '0')}` }
  const minutes = (from: string, to: string | null) => to ? Math.round((Date.parse(to) - Date.parse(from)) / 60_000) : ''
  const rows: (string | number | null)[][] = [['Tanggal', 'Username', 'Nama', 'Shift', 'Lokasi', 'Masuk', 'Pulang', 'Durasi (menit)', 'Status', 'Dikoreksi', 'Laporan awal', 'Laporan akhir', 'Telat (menit)', 'Pulang cepat (menit)', 'Lembur (menit)']]
  const params = new URLSearchParams(search)
  // One query for all rows: paging would count and skip the earlier rows again for every page (8 million rows read for 5,000 lines).
  const { items, total } = listPage<Row & { note_start: string | null; note_end: string | null }>(sql, FROM,
    `${COLUMNS}, (SELECT note FROM work_reports WHERE attendance_id = attendance.id AND kind = 'start') AS note_start, (SELECT note FROM work_reports WHERE attendance_id = attendance.id AND kind = 'end') AS note_end`,
    REPORT_LIST, { ...parseListQuery(params, REPORT_LIST), sort: 'date', page: 1, size: EXPORT_MAX_ROWS }, extraFilters(params))
  for (const row of items) {
    rows.push([row.date, row.username, row.name, row.shift_name, row.location_name, wall(row.check_in_at), wall(row.check_out_at), minutes(row.check_in_at, row.check_out_at),
      row.late ? 'Terlambat' : 'Tepat waktu', row.corrected ? 'Ya' : '', row.note_start, row.note_end, row.late_min, row.early_min, row.overtime_min])
  }
  const from = params.get('from'); const to = params.get('to')
  return { csv: toCsv(rows), truncated: total > EXPORT_MAX_ROWS, from: isIsoDate(from) ? from : null, to: isIsoDate(to) ? to : null }
}
