import { OPEN_WINDOW_MS, type Position } from '@/features/attendance/contract'
import type { ShiftTimes } from '@/features/attendance/hours'
import { PUNCH_LABELS, problemLabel, type Outside, type Problem, type PunchKind, type Requested, type Submission, type WaitingOpening } from './contract'

// Runs inside the Db Durable Object. Plain access to punch_requests for the code that punches (attendance and overtime), which
// must not import review/server.ts: that one writes attendance rows and imports them.

/**
 * The employee's waiting check-in (or start of overtime): one still open (younger than OPEN_WINDOW_MS, nothing sent after it),
 * otherwise the one dated `date`. The same rule as for a recorded row (`currentRecord`).
 */
export function waitingOpening(sql: SqlStorage, userId: number, kind: 'check-in' | 'overtime-start', date: string, now: Date): WaitingOpening | null {
  const row = sql.exec<{ id: number; date: string; at: string; closing_id: number | null; closing_at: string | null }>(`SELECT opening.id, opening.date, opening.at, closing.id AS closing_id, closing.at AS closing_at
    FROM punch_requests opening LEFT JOIN punch_requests closing ON closing.opens_id = opening.id
    WHERE opening.user_id = ? AND opening.kind = ? AND opening.status = 'pending' AND ((closing.id IS NULL AND opening.at >= ?) OR opening.date = ?)
    ORDER BY closing.id IS NOT NULL, opening.at DESC LIMIT 1`, userId, kind, new Date(now.getTime() - OPEN_WINDOW_MS).toISOString(), date).toArray()[0]
  return row ? { id: row.id, date: row.date, at: row.at, closing: row.closing_id !== null ? { id: row.closing_id, at: row.closing_at! } : null } : null
}

/** The waiting check-out of an attendance row, or the waiting end of an overtime session. */
export const waitingClosing = (sql: SqlStorage, column: 'attendance_id' | 'incidental_id', id: number): { id: number; at: string } | null =>
  sql.exec<{ id: number; at: string }>(`SELECT id, at FROM punch_requests WHERE ${column} = ? AND status = 'pending'`, id).toArray()[0] ?? null

export function addRequest(sql: SqlStorage, input: {
  userId: number; kind: PunchKind; date: string; now: Date; position: Position; place: { location: { id: number }; distance: number }; outside: Outside | null; photo: string; face: number | null
  shift?: ShiftTimes; instruction?: string; detail?: string; opensId?: number; attendanceId?: number; incidentalId?: number
}): Requested {
  const at = input.now.toISOString()
  const id = sql.exec<{ id: number }>(`INSERT INTO punch_requests (user_id, kind, date, at, latitude, longitude, accuracy, location_id, distance_m, reason, note, photo, face, shift_start, shift_end, instruction, detail, opens_id, attendance_id, incidental_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, input.userId, input.kind, input.date, at, input.position.latitude, input.position.longitude, input.position.accuracy,
    input.place.location.id, Math.round(input.place.distance), input.outside?.reason ?? null, input.outside?.note ?? '', input.photo, input.face, input.shift?.start_time ?? null, input.shift?.end_time ?? null,
    input.instruction ?? '', input.detail ?? '', input.opensId ?? null, input.attendanceId ?? null, input.incidentalId ?? null).one().id
  return { requested: { id, kind: input.kind, at } }
}

const WEEK_MS = 7 * 86_400_000

/** What the employee sent in the last week, newest first, with the admin's answer. A check-out sent along with its check-in is not listed apart. */
export function submissions(sql: SqlStorage, userId: number, now: Date): Submission[] {
  const since = new Date(now.getTime() - WEEK_MS).toISOString()
  const requests = sql.exec<{ id: number; kind: PunchKind; at: string; status: Submission['status']; decision_note: string }>(
    'SELECT id, kind, at, status, decision_note FROM punch_requests WHERE user_id = ? AND at >= ? AND opens_id IS NULL ORDER BY at DESC LIMIT 5', userId, since).toArray()
    .map((row): Submission => ({ id: `r${row.id}`, label: `${PUNCH_LABELS[row.kind]} di luar area`, at: row.at, status: row.status, note: row.decision_note }))
  const problems = sql.exec<{ id: number; problem: Problem; at: string; status: 'open' | 'resolved' | 'dismissed'; decision_note: string }>(
    'SELECT id, problem, at, status, decision_note FROM problem_reports WHERE user_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 5', userId, since).toArray()
    .map((row): Submission => ({ id: `p${row.id}`, label: `Laporan: ${problemLabel(row.problem)}`, at: row.at, status: row.status === 'open' ? 'pending' : row.status, note: row.decision_note }))
  return [...requests, ...problems].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)
}

/** A check-in of the last week that can no longer be closed by a check-out, and that nobody was told about yet. */
export function forgottenCheckOut(sql: SqlStorage, userId: number, now: Date): { date: string; check_in_at: string } | null {
  return sql.exec<{ date: string; check_in_at: string }>(`SELECT date, check_in_at FROM attendance WHERE user_id = ? AND check_out_at IS NULL AND check_in_at BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM problem_reports WHERE user_id = attendance.user_id AND problem = 'forgot-out' AND date = attendance.date)
      AND NOT EXISTS (SELECT 1 FROM punch_requests WHERE attendance_id = attendance.id AND kind = 'check-out' AND status = 'pending')
    ORDER BY check_in_at DESC LIMIT 1`, userId, new Date(now.getTime() - WEEK_MS).toISOString(), new Date(now.getTime() - OPEN_WINDOW_MS - 1).toISOString()).toArray()[0] ?? null
}
