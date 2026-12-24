import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { activeBranch, manager, reaches, scopeBranch, type Actor } from './access'
import { recheckTeacher, unassign, teachesLevel, type StudentFacts } from './assignment'
import { writeAudit } from './audit'
import { creditNotesOf, ledgerOf } from './balance'
import {
  asRecord, conflict, invalid, isError, levelOf, notFound, parseEnroll, parseId, parseStudent, parseStudentRows, stopNotices, STUDENT_STATUSES,
  type BimbelError, type EnrollInput, type ImportIssueRow, type CardPayment, type PromotionPreview, type PromotionResult, type Registered, type Student, type StudentCard, type StudentChange, type StudentInput, type StudentStatus,
} from './contract'
import { applyEnrollment, billedBefore, checkEnrollment, completeEnrollment, endAll, enrollmentsOf, type ReadyEnrollment } from './enrollments'
import { activeDiscounts } from './discounts'
import { invoicesOf } from './invoices'
import { leaveStart, pauseAll, pausedOf, resume, returnDay } from './pauses'
import { lessonsOf } from './student-attendance'
import { localDate, schoolYearOf } from './time'

// Students (SPEC 4.1–4.3, 4.6). Pusat writes in any branch, cabang in their own; a teacher has no access here (their
// "Siswa saya" page, phase 3, is separate and never shows the parent's phone). A record outside the actor's reach answers 404.

type Row = {
  id: number; branch_id: number; branch_name: string; name: string; birth_place: string; birth_date: string; address: string
  parent_name: string; parent_phone: string; grade: number; teacher_id: number | null; teacher_name: string | null
  status: StudentStatus; archived_at: string | null; registered_on: string; created_at: string; paused: number
}

const FROM = `bimbel_students s JOIN bimbel_branches b ON b.id = s.branch_id LEFT JOIN bimbel_teachers t ON t.id = s.teacher_id`
const COLUMNS = `s.id, s.branch_id, b.name AS branch_name, s.name, s.birth_place, s.birth_date, s.address, s.parent_name, s.parent_phone,
  s.grade, s.teacher_id, t.name AS teacher_name, s.status, s.archived_at, s.registered_on, s.created_at,
  (SELECT count(*) FROM bimbel_enrollments e JOIN bimbel_enrollment_pauses p ON p.enrollment_id = e.id AND p.to_on IS NULL WHERE e.student_id = s.id) AS paused`

const student = (row: Row): Student => ({
  id: row.id, branchId: row.branch_id, branchName: row.branch_name, name: row.name, birthPlace: row.birth_place, birthDate: row.birth_date,
  address: row.address, parentName: row.parent_name, parentPhone: row.parent_phone, grade: row.grade, level: levelOf(row.grade),
  teacherId: row.teacher_id, teacherName: row.teacher_name, status: row.status, archived: row.archived_at !== null,
  registeredOn: row.registered_on, createdAt: row.created_at, pausedPrograms: row.paused,
})

const LEVEL_SQL = `CASE WHEN s.grade = 0 THEN 'TK' WHEN s.grade <= 6 THEN 'SD' WHEN s.grade <= 9 THEN 'SMP' ELSE 'SMA' END`

const STUDENT_LIST: ListSpec = {
  search: 's.name',
  sort: { name: 's.name COLLATE NOCASE', grade: 's.grade', status: 's.status', registered_on: 's.registered_on' },
  defaultSort: 'name',
  facets: {
    status: { column: 's.status', values: { aktif: 'aktif', cuti: 'cuti', keluar: 'keluar' } },
    level: { column: LEVEL_SQL, values: { tk: 'TK', sd: 'SD', smp: 'SMP', sma: 'SMA' } },
    grade: { column: 's.grade', values: Object.fromEntries(Array.from({ length: 13 }, (_, grade) => [String(grade), grade])) },
  },
  tieBreaker: 's.id',
}

function find(sql: SqlStorage, actor: Actor, id: number): Row | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE s.id = ?`, id).toArray()[0]
  return row && reaches(actor, row.branch_id) ? row : null
}

const facts = (row: Row): StudentFacts => ({ id: row.id, branch_id: row.branch_id, grade: row.grade, status: row.status, archived_at: row.archived_at, teacher_id: row.teacher_id })
const reload = (sql: SqlStorage, actor: Actor, id: number) => student(find(sql, actor, id)!)
const factsOf = (sql: SqlStorage, id: number): StudentFacts => {
  const row = sql.exec<StudentFacts>('SELECT id, branch_id, grade, status, archived_at, teacher_id FROM bimbel_students WHERE id = ?', id).one()
  return row
}
const today = (sql: SqlStorage) => localDate(getSetting(sql, 'bimbel.timezone'))

/** `search` is the request's query string: q, sort, page, size, status, level, grade, plus cabang, guru (none, any, an id) and arsip=1. */
export function listStudents(sql: SqlStorage, userId: number, search: string): ListPage<Student> | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('cabang')
  const branchId = requested ? parseId(requested) : null
  if (requested && branchId === null) return invalid('Cabang tidak valid.')
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const where: string[] = [params.get('arsip') === '1' ? 's.archived_at IS NOT NULL' : 's.archived_at IS NULL']
  const values: SqlStorageValue[] = []
  if (scope.branch) { where.push('s.branch_id = ?'); values.push(scope.branch.id) }
  const teacher = params.get('guru')
  if (teacher === 'none') where.push('s.teacher_id IS NULL')
  else if (teacher === 'any') where.push('s.teacher_id IS NOT NULL')
  else if (teacher && parseId(teacher)) { where.push('s.teacher_id = ?'); values.push(parseId(teacher)!) }
  const page = listPage<Row>(sql, FROM, COLUMNS, STUDENT_LIST, parseListQuery(params, STUDENT_LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(student), total: page.total }
}

export function getStudent(sql: SqlStorage, userId: number, id: number): Student | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = find(sql, actor, id)
  return row ? student(row) : notFound('Siswa')
}

/** `Kartu siswa`: one student's programs, invoices and payments, the latter two in time order. */
export function studentCard(sql: SqlStorage, userId: number, studentId: number): StudentCard | BimbelError {
  const student = getStudent(sql, userId, studentId)
  if (isError(student)) return student
  const payments = sql.exec<Omit<CardPayment, 'voided'> & { voidedAt: string | null }>(`SELECT p.id, p.number, p.status, p.reject_reason AS rejectReason, p.amount, p.paid_on AS paidOn, p.method, p.voided_at AS voidedAt, p.void_reason AS voidReason, p.sent_at AS sentAt, u.username AS recordedBy
    FROM bimbel_payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE p.student_id = ? ORDER BY p.paid_on, p.id`, studentId).toArray().map(({ voidedAt, ...payment }) => ({ ...payment, voided: voidedAt !== null }))
  return { student, enrollments: enrollmentsOf(sql, studentId), invoices: invoicesOf(sql, studentId, false), payments, billed: billedBefore(sql, studentId), discounts: activeDiscounts(sql), ledger: ledgerOf(sql, studentId), creditNotes: creditNotesOf(sql, 'x.student_id', studentId), lessons: lessonsOf(sql, studentId) }
}

const INSERT = `INSERT INTO bimbel_students (branch_id, name, birth_place, birth_date, address, parent_name, parent_phone, grade, status, registered_on)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?) RETURNING id`

const insertStudent = (sql: SqlStorage, branchId: number, input: StudentInput, date: string) =>
  sql.exec<{ id: number }>(INSERT, branchId, input.name, input.birthPlace, input.birthDate, input.address, input.parentName, input.parentPhone, input.grade, date).one().id

/** Registers a student and, unless `programId` is null, enrolls them (SPEC 4.1): all of it or nothing. */
export function registerStudent(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): Registered | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const input = parseStudent(value)
  if (isError(input)) return input
  const date = today(sql)
  const program = programOf(value, date)
  if (isError(program)) return program
  const ready = program && checkEnrollment(sql, scope.branch, input.grade, program)
  if (isError(ready)) return ready
  const id = insertStudent(sql, scope.branch.id, input, date)
  const enrolled = program && ready ? completeEnrollment(sql, actor, scope.branch, { id, name: input.name, parent_name: input.parentName }, program, ready) : null
  return { student: reload(sql, actor, id), invoices: enrolled?.invoices ?? 0, receipt: enrolled?.receipt ?? null, notices: enrolled?.notices ?? [] }
}

/** The program chosen along with a registration or an import, or null when `programId` is null: a student may join one later. */
const programOf = (value: unknown, date: string): EnrollInput | null | BimbelError =>
  asRecord(value)?.programId === null ? null : parseEnroll(value, date)

export function updateStudent(sql: SqlStorage, userId: number, id: number, value: unknown): StudentChange | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = find(sql, actor, id)
  if (!current) return notFound('Siswa')
  const input = parseStudent(value)
  if (isError(input)) return input
  sql.exec(`UPDATE bimbel_students SET name = ?, birth_place = ?, birth_date = ?, address = ?, parent_name = ?, parent_phone = ?, grade = ? WHERE id = ?`,
    input.name, input.birthPlace, input.birthDate, input.address, input.parentName, input.parentPhone, input.grade, id)
  const notices: string[] = []
  if (input.grade !== current.grade) {
    const notice = recheckTeacher(sql, factsOf(sql, id))
    if (notice) notices.push(notice)
  }
  return { student: reload(sql, actor, id), issued: 0, notices }
}

/**
 * `{ status, date, waive }`. Leaving (`keluar`) also ends the enrollments; `waive` drops the instalments still owed. `cuti`
 * pauses every program from `date` on; back to `aktif`, `date` is the first day back and this month may be billed at once.
 */
export function setStatus(sql: SqlStorage, userId: number, id: number, value: unknown): StudentChange | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = find(sql, actor, id)
  if (!current) return notFound('Siswa')
  const change = asRecord(value)
  const status = change?.status as StudentStatus
  if (!STUDENT_STATUSES.includes(status)) return invalid('Status tidak valid.')
  const notices: string[] = []
  let issued = 0
  if (status !== current.status) {
    const day = today(sql)
    const from = status === 'cuti' ? leaveStart(change?.date, day) : null
    if (isError(from)) return from
    if (from && from > day) return invalid('Hari pertama cuti paling lambat hari ini.', { date: 'Hari pertama cuti paling lambat hari ini.' })
    const paused = status === 'aktif' && current.status === 'cuti' ? pausedOf(sql, id) : null
    const back = paused && returnDay(sql, paused, change?.date, day)
    if (isError(back)) return back
    sql.exec('UPDATE bimbel_students SET status = ? WHERE id = ?', status, id)
    if (from) {
      pauseAll(sql, id, from)
      writeAudit(sql, actor, { action: 'Cuti dimulai', branchId: current.branch_id, detail: { studentId: id, name: current.name, from } })
    }
    if (paused && back) {
      issued = resume(sql, paused, back, day)
      writeAudit(sql, actor, { action: 'Cuti berakhir', branchId: current.branch_id, detail: { studentId: id, name: current.name, back, issued } })
    }
    if (status === 'keluar') {
      if (current.teacher_id !== null) notices.push('Guru dilepas dari siswa ini dan sesinya dihapus.')
      unassign(sql, id)
      notices.push(...stopNotices(endAll(sql, actor, id, 'berhenti', change?.waive === true)))
    } else if (status === 'aktif') {
      const notice = recheckTeacher(sql, factsOf(sql, id))
      if (notice) notices.push(notice)
    }
    if (status === 'keluar' || current.status === 'keluar') {
      writeAudit(sql, actor, { action: status === 'keluar' ? 'Siswa keluar' : 'Siswa aktif kembali', branchId: current.branch_id, detail: { studentId: id, name: current.name } })
    }
  }
  return { student: reload(sql, actor, id), issued, notices }
}

/** Archive (`archived: true`) or restore a student. Restoring checks the teacher against the quota again. */
export function setArchived(sql: SqlStorage, userId: number, id: number, archived: boolean): StudentChange | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = find(sql, actor, id)
  if (!current) return notFound('Siswa')
  const notices: string[] = []
  if (archived !== (current.archived_at !== null)) {
    sql.exec('UPDATE bimbel_students SET archived_at = ? WHERE id = ?', archived ? new Date().toISOString() : null, id)
    if (!archived) {
      const notice = recheckTeacher(sql, factsOf(sql, id))
      if (notice) notices.push(notice)
    }
    writeAudit(sql, actor, { action: archived ? 'Siswa diarsipkan' : 'Siswa dipulihkan', branchId: current.branch_id, detail: { studentId: id, name: current.name } })
  }
  return { student: reload(sql, actor, id), issued: 0, notices }
}

// ---------- Yearly promotion ----------

type PromotionRow = { id: number; name: string; grade: number; teacher_id: number | null; teacher_name: string | null }

/** Students the admin may promote now: active, not archived, and not yet promoted in this school year. */
function promotable(sql: SqlStorage, branchId: number, schoolYear: string): PromotionRow[] {
  return sql.exec<PromotionRow>(`SELECT s.id, s.name, s.grade, s.teacher_id, t.name AS teacher_name FROM bimbel_students s LEFT JOIN bimbel_teachers t ON t.id = s.teacher_id
    WHERE s.branch_id = ? AND s.archived_at IS NULL AND s.status = 'aktif'
      AND NOT EXISTS (SELECT 1 FROM bimbel_student_promotions p WHERE p.student_id = s.id AND p.school_year = ?)
    ORDER BY s.grade DESC, s.name COLLATE NOCASE`, branchId, schoolYear).toArray()
}

const losesTeacher = (sql: SqlStorage, row: Pick<PromotionRow, 'grade' | 'teacher_id'>) =>
  row.teacher_id !== null && (row.grade === 12 || !teachesLevel(sql, row.teacher_id, levelOf(row.grade + 1)))

/** The list to choose from, with what would happen to each student. Reads only. */
export function promotionPreview(sql: SqlStorage, userId: number, branchId: number | null): PromotionPreview | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const schoolYear = schoolYearOf(today(sql))
  const branch = scope.branch!.id
  const rows = promotable(sql, branch, schoolYear)
  const onLeave = sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE branch_id = ? AND archived_at IS NULL AND status = 'cuti'", branch).one().n
  const alreadyPromoted = sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_student_promotions p JOIN bimbel_students s ON s.id = p.student_id WHERE s.branch_id = ? AND p.school_year = ?', branch, schoolYear).one().n
  return {
    schoolYear, onLeave, alreadyPromoted,
    students: rows.map(row => ({ id: row.id, name: row.name, grade: row.grade, level: levelOf(row.grade), nextGrade: row.grade === 12 ? null : row.grade + 1, teacherName: row.teacher_name, losesTeacher: losesTeacher(sql, row) })),
  }
}

/**
 * `{ studentIds }`: promotes only the students the admin picked. Each one moves up one grade (grade 12 graduates: status
 * `keluar`, enrollments ended as `selesai`) and loses the teacher when the new level is not taught; a student moves at most once per school year. A
 * picked student who no longer qualifies (left, archived, on leave, another branch, already moved) is skipped and named.
 */
export function promote(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): PromotionResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const branch = scope.branch!
  const raw = asRecord(value)?.studentIds
  const ids = Array.isArray(raw) ? raw.map(parseId) : null
  if (!ids || ids.length === 0 || ids.length > 1000 || ids.includes(null)) return invalid('Pilih minimal satu siswa untuk dinaikkan kelas.')
  const schoolYear = schoolYearOf(today(sql))
  const eligible = new Map(promotable(sql, branch.id, schoolYear).map(row => [row.id, row]))
  const result: PromotionResult = { schoolYear, promoted: 0, graduated: 0, unassigned: 0, skipped: [], debts: [] }
  for (const id of new Set(ids as number[])) {
    const row = eligible.get(id)
    if (!row) {
      const known = sql.exec<{ name: string; branch_id: number }>('SELECT name, branch_id FROM bimbel_students WHERE id = ?', id).toArray()[0]
      const done = known && known.branch_id === branch.id && sql.exec('SELECT 1 FROM bimbel_student_promotions WHERE student_id = ? AND school_year = ?', id, schoolYear).toArray().length > 0
      result.skipped.push({ studentId: id, name: known && known.branch_id === branch.id ? known.name : `Siswa #${id}`, message: !known || known.branch_id !== branch.id ? 'Siswa tidak ditemukan di cabang ini.' : done ? `Sudah naik kelas di tahun ajaran ${schoolYear}.` : 'Siswa tidak aktif (cuti, keluar, atau diarsipkan).' })
      continue
    }
    const graduates = row.grade === 12
    if (losesTeacher(sql, row)) { unassign(sql, row.id); result.unassigned++ }
    if (graduates) { sql.exec("UPDATE bimbel_students SET status = 'keluar' WHERE id = ?", row.id); unassign(sql, row.id); const { debt } = endAll(sql, actor, row.id, 'selesai', false); if (debt) result.debts.push({ studentId: row.id, name: row.name, debt }); result.graduated++ }
    else { sql.exec('UPDATE bimbel_students SET grade = grade + 1 WHERE id = ?', row.id); result.promoted++ }
    sql.exec('INSERT INTO bimbel_student_promotions (student_id, school_year, graduated) VALUES (?, ?, ?)', row.id, schoolYear, graduates ? 1 : 0)
  }
  if (result.promoted + result.graduated > 0) {
    sql.exec(`INSERT INTO bimbel_promotions (branch_id, school_year, promoted, graduated, unassigned) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(branch_id, school_year) DO UPDATE SET promoted = promoted + excluded.promoted, graduated = graduated + excluded.graduated, unassigned = unassigned + excluded.unassigned, done_at = excluded.done_at`,
      branch.id, schoolYear, result.promoted, result.graduated, result.unassigned)
    writeAudit(sql, actor, { action: 'Kenaikan kelas', branchId: branch.id, detail: { schoolYear, promoted: result.promoted, graduated: result.graduated, unassigned: result.unassigned, picked: ids.length } })
  }
  return result
}

// ---------- Import ----------

export function previewImport(sql: SqlStorage, userId: number, branchId: number | null, records: unknown): { issues: ImportIssueRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const parsed = parseStudentRows(records)
  if (isError(parsed)) return parsed
  return { issues: 'issues' in parsed ? parsed.issues : [] }
}

/**
 * `{ records, programId, startOn }`: saves every row or none. Imported students are existing ones: they join the program
 * without its one-time fees, and the next run sends their first invoice.
 */
export function importStudents(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): { created: number; notices: string[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const parsed = parseStudentRows(asRecord(value)?.records)
  if (isError(parsed)) return parsed
  if ('issues' in parsed) return invalid(`${parsed.issues.length} sel perlu diperbaiki: ${parsed.issues[0]!.message}`)
  const date = today(sql)
  const program = programOf(value, date)
  if (isError(program)) return program
  // What an enrollment copies depends only on the grade, so one check per grade covers all rows.
  const byGrade = new Map<number, ReadyEnrollment>()
  for (const { grade } of program ? parsed.rows : []) {
    if (byGrade.has(grade)) continue
    const ready = checkEnrollment(sql, scope.branch, grade, program!, true)
    if (isError(ready)) return ready
    byGrade.set(grade, ready)
  }
  for (const input of parsed.rows) {
    const id = insertStudent(sql, scope.branch.id, input, date)
    const ready = byGrade.get(input.grade)
    if (ready) applyEnrollment(sql, scope.branch, id, ready)
  }
  const [first] = byGrade.values()
  writeAudit(sql, actor, { action: 'Siswa diimpor', branchId: scope.branch.id, detail: { count: parsed.rows.length, program: first?.programName, startOn: first?.startOn } })
  return { created: parsed.rows.length, notices: [...new Set([...byGrade.values()].flatMap(ready => ready.notices))] }
}
