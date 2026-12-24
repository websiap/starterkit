import { addMonths, visitPeriod, type Fee, type Period } from './periods'

// Fees per visit (SPEC 6.16). A visit is a lesson its fee asks for; it is billed once, and which line did that is kept
// on the lesson itself. So it does not matter when it was entered or how often a run is repeated.

/** Whether lesson `a` is a visit fee `f` asks for: `izin` never is. */
export const VISIT_SQL = "(a.status = 'hadir' OR (a.status = 'alpa' AND json_extract(f.params, '$.absentCounts')))"
/** The visits of fee `f` that are not billed yet, dated before `?`. */
export const OPEN_VISITS = `bimbel_student_attendance a WHERE a.enrollment_id = f.enrollment_id AND a.billed_line_id IS NULL AND a.date < ? AND ${VISIT_SQL}`

/** How many visits of a student's enrollments no line bills yet, this month's included; only of those with a fee per visit. */
export const openVisitsOf = (sql: SqlStorage, studentId: number) => new Map(sql.exec<{ id: number; open: number }>(`SELECT e.id, (SELECT count(*) FROM ${OPEN_VISITS}) AS open
  FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id WHERE e.student_id = ? AND f.plan_type = 'usage'`, '9999', studentId).toArray().map(row => [row.id, row.open]))

/** The line for all visits of a fee up to month `closed` that no line bills, and those visits; null when there are none. */
export function visitsDue(sql: SqlStorage, feeId: number, fee: Extract<Fee, { planType: 'usage' }>, closed: string, issuedOn: string): { period: Period; visits: number[] } | null {
  const rows = sql.exec<{ id: number; month: string }>(`SELECT a.id, substr(a.date, 1, 7) AS month FROM bimbel_enrollment_fees f CROSS JOIN ${OPEN_VISITS} AND f.id = ? ORDER BY a.date DESC`, `${addMonths(closed, 1)}-01`, feeId).toArray()
  if (!rows.length) return null
  const held = new Set(sql.exec<{ key: string }>('SELECT period_key AS key FROM bimbel_invoice_lines WHERE enrollment_fee_id = ? AND holds_period = 1 AND period_key BETWEEN ? AND ?', feeId, closed, `${closed}#~`).toArray().map(row => row.key))
  let number = 1
  while (held.has(number === 1 ? closed : `${closed}#${number}`)) number++
  return { period: visitPeriod(fee, closed, [...Map.groupBy(rows, row => row.month)].map(([month, list]) => [month, list.length]), number, issuedOn), visits: rows.map(row => row.id) }
}

/** Their line was voided to be billed again: the visits of an invoice are open once more. */
export const releaseVisits = (sql: SqlStorage, invoiceId: number) =>
  sql.exec('UPDATE bimbel_student_attendance SET billed_line_id = NULL WHERE billed_line_id IN (SELECT id FROM bimbel_invoice_lines WHERE invoice_id = ?)', invoiceId)
