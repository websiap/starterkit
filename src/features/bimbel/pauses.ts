import { manager, reaches, type Actor } from './access'
import { writeAudit } from './audit'
import { asRecord, conflict, dateValue, invalid, isError, notFound, type BimbelError, type EnrollmentPause, type ResumeResult, type StudentStatus } from './contract'
import { businessToday } from './defaults'
import { generateFor } from './invoices'
import { extendLots } from './packages'
import { addDays, monthOf, yearOf } from './time'

// Leave (SPEC 6.10): pauses of an enrollment, of one program or of all a student takes. A recurring period whose first
// day falls in one is not billed (`generateFor`), and that prolongs no plan; only session packages expire later. At most one pause of an enrollment has no last day.

const required = (error: string) => invalid(error, { date: error })

/** The first day of a leave: today when the caller sends none. */
export function leaveStart(value: unknown, today: string): string | BimbelError {
  const date = value === undefined ? today : dateValue(value)
  return date ?? required('Hari pertama cuti wajib diisi.')
}

/** Opens a leave from `from`, at the earliest from the start of the enrollment. One that is open and starts later moves forward. */
export function openPause(sql: SqlStorage, enrollmentId: number, startOn: string, from: string) {
  sql.exec(`INSERT INTO bimbel_enrollment_pauses (enrollment_id, from_on) VALUES (?, ?)
    ON CONFLICT(enrollment_id) WHERE to_on IS NULL DO UPDATE SET from_on = min(from_on, excluded.from_on)`, enrollmentId, from < startOn ? startOn : from)
}

/** Closes the open leaves with `last` as their last day; one that starts after it never was. Session packages last as much longer. */
export function closePauses(sql: SqlStorage, enrollmentIds: number[], last: string) {
  for (const id of enrollmentIds) {
    sql.exec('DELETE FROM bimbel_enrollment_pauses WHERE enrollment_id = ? AND to_on IS NULL AND from_on > ?', id, last)
    for (const { from_on } of sql.exec<{ from_on: string }>('UPDATE bimbel_enrollment_pauses SET to_on = ? WHERE enrollment_id = ? AND to_on IS NULL RETURNING from_on', last, id).toArray()) extendLots(sql, id, from_on, last)
  }
}

/** Opens a leave on every active enrollment of a student (`cuti`). */
export function pauseAll(sql: SqlStorage, studentId: number, from: string) {
  for (const row of sql.exec<{ id: number; start_on: string }>("SELECT id, start_on FROM bimbel_enrollments WHERE student_id = ? AND status = 'aktif'", studentId).toArray()) openPause(sql, row.id, row.start_on, from)
}

/** The enrollments of a student with an open leave. */
export const pausedOf = (sql: SqlStorage, studentId: number) =>
  sql.exec<{ id: number }>('SELECT e.id FROM bimbel_enrollments e JOIN bimbel_enrollment_pauses p ON p.enrollment_id = e.id AND p.to_on IS NULL WHERE e.student_id = ?', studentId).toArray().map(row => row.id)

/** Checks the first day back. A leave that is still ahead has no first day to be before: it is dropped. */
export function returnDay(sql: SqlStorage, enrollmentIds: number[], value: unknown, today: string): string | BimbelError {
  const back = value === undefined ? today : dateValue(value)
  if (!back) return required('Tanggal kembali wajib diisi.')
  if (back > today) return required('Tanggal kembali paling lambat hari ini.')
  const early = enrollmentIds.some(id => sql.exec('SELECT 1 FROM bimbel_enrollment_pauses WHERE enrollment_id = ? AND to_on IS NULL AND from_on <= ? AND from_on > ?', id, today, back).toArray().length > 0)
  return early ? required('Tanggal kembali tidak boleh sebelum hari pertama cuti.') : back
}

/** Ends the leaves the day before `back` and issues what this month now asks for, as enrolling does. Returns the new invoices. */
export function resume(sql: SqlStorage, enrollmentIds: number[], back: string, today: string): number {
  closePauses(sql, enrollmentIds, addDays(back, -1))
  return enrollmentIds.length ? generateFor(sql, null, yearOf(today), monthOf(today), enrollmentIds).created : 0
}

type Row = { id: number; branch_id: number; start_on: string; status: string; program: string; student_id: number; name: string; student_status: StudentStatus; archived_at: string | null; open: number }

function enrollmentRow(sql: SqlStorage, actor: Actor, id: number): Row | BimbelError {
  const row = sql.exec<Row>(`SELECT e.id, e.branch_id, e.start_on, e.status, p.name AS program, s.id AS student_id, s.name, s.status AS student_status, s.archived_at,
      EXISTS (SELECT 1 FROM bimbel_enrollment_pauses u WHERE u.enrollment_id = e.id AND u.to_on IS NULL) AS open
    FROM bimbel_enrollments e JOIN bimbel_programs p ON p.id = e.program_id JOIN bimbel_students s ON s.id = e.student_id WHERE e.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Pendaftaran program')
  if (row.status !== 'aktif') return conflict('Program ini sudah berakhir.')
  if (row.student_status === 'cuti') return conflict('Siswa sedang cuti dari semua programnya. Aktifkan lagi siswanya.')
  return row.archived_at ? conflict('Siswa ini diarsipkan.') : row
}

/** `{ date }`: `Cutikan program ini`. The student stays active; the first day may be ahead. */
export function pauseEnrollment(sql: SqlStorage, userId: number, id: number, value: unknown): EnrollmentPause | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = enrollmentRow(sql, actor, id)
  if (isError(row)) return row
  if (row.open) return conflict('Program ini sudah cuti.')
  const from = leaveStart(asRecord(value)?.date, businessToday(sql))
  if (isError(from)) return from
  openPause(sql, id, row.start_on, from)
  writeAudit(sql, actor, { action: 'Cuti dimulai', branchId: row.branch_id, detail: { studentId: row.student_id, name: row.name, program: row.program, from } })
  return { fromOn: from < row.start_on ? row.start_on : from, toOn: null }
}

/** `{ date }`, the first day back: `Lanjutkan program`. */
export function resumeEnrollment(sql: SqlStorage, userId: number, id: number, value: unknown): ResumeResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = enrollmentRow(sql, actor, id)
  if (isError(row)) return row
  if (!row.open) return conflict('Program ini tidak sedang cuti.')
  const today = businessToday(sql)
  const back = returnDay(sql, [id], asRecord(value)?.date, today)
  if (isError(back)) return back
  const issued = resume(sql, [id], back, today)
  writeAudit(sql, actor, { action: 'Cuti berakhir', branchId: row.branch_id, detail: { studentId: row.student_id, name: row.name, program: row.program, back, issued } })
  return { issued }
}
