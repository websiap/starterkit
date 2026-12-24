import { manager, scopeBranch } from './access'
import { isError, type BimbelError, type LessonStatus, type Pack, type SessionLot, type SessionReportRow } from './contract'
import { businessToday } from './defaults'
import { CREDITED_SQL, PAID_SQL } from './line-money'
import type { CreditParams } from './periods'
import { addDays, daysBetween } from './time'

// Session packages (SPEC 6.15). A package line with nothing left to pay grants a lot of sessions; a lesson takes one, or is
// owed. Which lesson takes from which lot is never decided step by step: `recount` works all of it out anew from what is
// recorded, after every change to a payment, a credit note, an invoice, a lesson or a leave. Nothing else writes `free`,
// `lot_id` or `owed`, so those changes cannot disagree with one another.

type LineRow = { id: number; room: number; settled: number; lot_id: number | null; expires_on: string | null; free: number | null }
type Lot = { id: number; expiresOn: string | null; was: number; free: number }
type LessonRow = { id: number; date: string; status: LessonStatus; lot_id: number | null; owed: number }

/** Whether a lesson takes a session: `izin` never does. */
export const takesSession = (status: LessonStatus, params: CreditParams) => status === 'hadir' || (status === 'alpa' && params.absentUses)

/**
 * The one place that gives lots and covers lessons, for one enrollment. Lessons go in the order of date and hour, each to
 * the lot that expires first among those valid on its day; one that finds none is owed. Because a later lesson can use no
 * lot an earlier one could not, this leaves as few owed as possible, and those are the latest. Writes only what differs.
 */
export function recount(sql: SqlStorage, enrollmentId: number) {
  const fee = sql.exec<{ id: number; params: string }>("SELECT id, params FROM bimbel_enrollment_fees WHERE enrollment_id = ? AND plan_type = 'credit'", enrollmentId).toArray()[0]
  if (!fee) return
  const params = JSON.parse(fee.params) as CreditParams
  const today = businessToday(sql)
  const lines = sql.exec<LineRow>(`SELECT l.id, max(0, l.sessions - coalesce((SELECT sum(n.sessions) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0)) AS room,
      x.voided_at IS NULL AND l.amount - ${CREDITED_SQL} - ${PAID_SQL} = 0 AS settled, t.id AS lot_id, t.expires_on, t.free
    FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id LEFT JOIN bimbel_session_lots t ON t.line_id = l.id
    WHERE l.enrollment_fee_id = ? AND l.holds_period = 1 AND l.sessions IS NOT NULL ORDER BY l.id`, fee.id).toArray()
  const lots = lines.filter(line => line.settled).map((line): Lot => {
    if (line.lot_id !== null) return { id: line.lot_id, expiresOn: line.expires_on, was: line.free!, free: line.room }
    const expiresOn = params.expiresDays === null ? null : addDays(today, params.expiresDays)
    const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_session_lots (line_id, enrollment_id, granted_on, expires_on, free) VALUES (?, ?, ?, ?, ?) RETURNING id', line.id, enrollmentId, today, expiresOn, line.room).one()
    return { id, expiresOn, was: line.room, free: line.room }
  }).sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999') || a.id - b.id)

  for (const lesson of sql.exec<LessonRow>('SELECT id, date, status, lot_id, owed FROM bimbel_student_attendance WHERE enrollment_id = ? ORDER BY date, start_min', enrollmentId).toArray()) {
    const takes = takesSession(lesson.status, params)
    const lot = takes ? lots.find(item => item.free > 0 && (item.expiresOn === null || item.expiresOn >= lesson.date)) : undefined
    if (lot) lot.free--
    const owed = takes && !lot ? 1 : 0
    if (lesson.lot_id !== (lot?.id ?? null) || lesson.owed !== owed) sql.exec('UPDATE bimbel_student_attendance SET lot_id = ?, owed = ? WHERE id = ?', lot?.id ?? null, owed, lesson.id)
  }
  for (const lot of lots) if (lot.free !== lot.was) sql.exec('UPDATE bimbel_session_lots SET free = ? WHERE id = ?', lot.free, lot.id)
  // Last: no lesson points at these any more.
  for (const line of lines) if (!line.settled && line.lot_id !== null) sql.exec('DELETE FROM bimbel_session_lots WHERE id = ?', line.lot_id)
}

/** Recounts the enrollments with a package on this invoice, after a change to what is paid on it. */
export function recountInvoice(sql: SqlStorage, invoiceId: number) {
  for (const row of sql.exec<{ id: number }>('SELECT DISTINCT f.enrollment_id AS id FROM bimbel_invoice_lines l JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id WHERE l.invoice_id = ? AND l.sessions IS NOT NULL', invoiceId).toArray()) recount(sql, row.id)
}

/**
 * For a line `l` with sessions: how many are not used, so a credit note may cancel them. Before it is paid nothing is.
 * Those of a lot that expired count: their money may be given back.
 */
export const UNUSED_SQL = `coalesce((SELECT t.free FROM bimbel_session_lots t WHERE t.line_id = l.id),
  l.sessions - coalesce((SELECT sum(n.sessions) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0))`

/** How many lessons use a package that this payment or use of balance paid: they lose it when the money is taken off again. */
export const usedSessions = (source: 'payment_id' | 'balance_id', id: string) => `(SELECT count(*) FROM bimbel_allocations u JOIN bimbel_session_lots t ON t.line_id = u.line_id
  JOIN bimbel_student_attendance s ON s.lot_id = t.id WHERE u.${source} = ${id} AND u.voided_at IS NULL)`

/** A leave from `from` to `last` has ended: lots that had not expired when it began last as much longer, one granted during it from that day on. */
export function extendLots(sql: SqlStorage, enrollmentId: number, from: string, last: string) {
  for (const lot of sql.exec<{ id: number; granted_on: string; expires_on: string }>('SELECT id, granted_on, expires_on FROM bimbel_session_lots WHERE enrollment_id = ? AND expires_on >= ? AND granted_on <= ?', enrollmentId, from, last).toArray()) {
    const days = daysBetween(lot.granted_on > from ? lot.granted_on : from, last) + 1
    sql.exec('UPDATE bimbel_session_lots SET expires_on = ? WHERE id = ?', addDays(lot.expires_on, days), lot.id)
  }
  recount(sql, enrollmentId)
}

/** Lot `t` has not expired today (`?` twice); while a leave is open, on its first day: its return moves the expiry. */
const VALID = '(t.expires_on IS NULL OR t.expires_on >= coalesce((SELECT u.from_on FROM bimbel_enrollment_pauses u WHERE u.enrollment_id = t.enrollment_id AND u.to_on IS NULL AND u.from_on <= ?), ?))'
/** A lot of enrollment `f` that still counts today. */
const LIVE_LOT = `t.enrollment_id = f.enrollment_id AND t.free > 0 AND ${VALID}`

/** The sessions of those enrollments that have a package. `teacher`: without what is not paid, and without a refill. */
export function packsOf(sql: SqlStorage, enrollmentIds: number[], teacher: boolean): Map<number, Pack> {
  if (!enrollmentIds.length) return new Map()
  const today = businessToday(sql)
  return new Map(sql.exec<{ id: number; left: number; until: string | null; debt: number; unpaid: number; active: number }>(`SELECT f.enrollment_id AS id, e.status = 'aktif' AS active,
      coalesce((SELECT sum(t.free) FROM bimbel_session_lots t WHERE ${LIVE_LOT}), 0) AS left, (SELECT min(t.expires_on) FROM bimbel_session_lots t WHERE ${LIVE_LOT}) AS until,
      (SELECT count(*) FROM bimbel_student_attendance a WHERE a.enrollment_id = f.enrollment_id AND a.owed = 1) AS debt,
      EXISTS (SELECT 1 FROM ${UNPAID} AND x.student_id = e.student_id AND l.enrollment_fee_id = f.id) AS unpaid
    FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id WHERE e.id IN (SELECT value FROM json_each(?)) AND f.plan_type = 'credit'`,
  today, today, today, today, JSON.stringify(enrollmentIds)).toArray().map(({ id, active, unpaid, ...pack }) => [id, { ...pack, unpaid: !teacher && unpaid === 1, refill: !teacher && active === 1 }]))
}

/** Every package that was paid for a student, newest first; and since when each enrollment owes. */
export function lotsOf(sql: SqlStorage, studentId: number): { lots: (SessionLot & { enrollmentId: number })[]; debtSince: Map<number, string> } {
  const today = businessToday(sql)
  return {
    lots: sql.exec<Omit<SessionLot, 'expired'> & { enrollmentId: number; valid: number }>(`SELECT t.id, t.enrollment_id AS enrollmentId, l.description, t.granted_on AS grantedOn, t.expires_on AS expiresOn, l.sessions, t.free, ${VALID} AS valid,
        (SELECT count(*) FROM bimbel_student_attendance a WHERE a.lot_id = t.id) AS used, coalesce((SELECT sum(n.sessions) FROM bimbel_credit_notes n WHERE n.line_id = l.id AND n.voided_at IS NULL), 0) AS cancelled
      FROM bimbel_enrollments e JOIN bimbel_session_lots t ON t.enrollment_id = e.id JOIN bimbel_invoice_lines l ON l.id = t.line_id WHERE e.student_id = ? ORDER BY t.id DESC`, today, today, studentId).toArray().map(({ valid, ...lot }) => ({ ...lot, expired: !valid })),
    debtSince: new Map(sql.exec<{ id: number; since: string }>('SELECT e.id, min(a.date) AS since FROM bimbel_enrollments e JOIN bimbel_student_attendance a ON a.enrollment_id = e.id AND a.owed = 1 WHERE e.student_id = ? GROUP BY e.id', studentId).toArray().map(row => [row.id, row.since])),
  }
}

/** The report `Sisa sesi`: the largest debt first, then what expires soonest. An ended enrollment is in it while it owes; an archived student is not. */
export function sessionReport(sql: SqlStorage, userId: number, branchId: number | null): { items: SessionReportRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const rows = sql.exec<Omit<SessionReportRow, 'pack'>>(`SELECT e.id AS enrollmentId, s.id AS studentId, s.name AS studentName, b.name AS branchName, p.name AS programName, i.name AS feeName, e.status
    FROM bimbel_enrollment_fees f JOIN bimbel_enrollments e ON e.id = f.enrollment_id JOIN bimbel_students s ON s.id = e.student_id JOIN bimbel_branches b ON b.id = s.branch_id
      JOIN bimbel_programs p ON p.id = e.program_id JOIN bimbel_fee_items i ON i.id = f.fee_item_id
    WHERE f.plan_type = 'credit' AND s.archived_at IS NULL AND (e.status = 'aktif' OR EXISTS (SELECT 1 FROM bimbel_student_attendance a WHERE a.enrollment_id = e.id AND a.owed = 1))
      ${scope.branch ? 'AND s.branch_id = ?' : ''} ORDER BY s.name COLLATE NOCASE, e.id`, ...(scope.branch ? [scope.branch.id] : [])).toArray()
  const packs = packsOf(sql, rows.map(row => row.enrollmentId), false)
  return { items: rows.map(row => ({ ...row, pack: packs.get(row.enrollmentId)! })).sort((a, b) => b.pack.debt - a.pack.debt || (a.pack.until ?? '9999').localeCompare(b.pack.until ?? '9999')) }
}

/** Package lines `l` that wait to be paid: on an open invoice `x`, and they have granted nothing. Add the student and the fee: the open invoices of a student are few. */
export const UNPAID = `bimbel_invoices x CROSS JOIN bimbel_invoice_lines l ON l.invoice_id = x.id
  WHERE x.owed > 0 AND l.sessions IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bimbel_session_lots g WHERE g.line_id = l.id)`
