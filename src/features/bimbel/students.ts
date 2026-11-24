import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { actorOf, activeBranch, allow, reaches, scopeBranch, type Actor } from './access'
import { recheckTeacher, unassign, teachesLevel, type StudentFacts } from './assignment'
import { writeAudit } from './audit'
import { insertBill, tariffFor } from './billing'
import {
  conflict, invalid, isError, levelOf, notFound, parseId, parseRegistration, parseStudent, parseStudentRows, STUDENT_STATUSES,
  type BimbelError, type ImportIssueRow, type PromotionPreview, type Student, type StudentChange, type StudentStatus,
} from './contract'
import { firstOfMonth, localDate, monthOf, schoolYearOf, yearOf } from './time'

// Students (SPEC 4.1–4.3, 4.6). Pusat writes in any branch, cabang in their own; a teacher has no access here (their
// "Siswa saya" page, phase 3, is separate and never shows the parent's phone). A record outside the actor's reach answers 404.

type Row = {
  id: number; branch_id: number; branch_name: string; name: string; birth_place: string; birth_date: string; address: string
  parent_name: string; parent_phone: string; grade: number; teacher_id: number | null; teacher_name: string | null
  status: StudentStatus; archived_at: string | null; registered_on: string; created_at: string
}

const FROM = `bimbel_students s JOIN bimbel_branches b ON b.id = s.branch_id LEFT JOIN bimbel_teachers t ON t.id = s.teacher_id`
const COLUMNS = `s.id, s.branch_id, b.name AS branch_name, s.name, s.birth_place, s.birth_date, s.address, s.parent_name, s.parent_phone,
  s.grade, s.teacher_id, t.name AS teacher_name, s.status, s.archived_at, s.registered_on, s.created_at`

const student = (row: Row): Student => ({
  id: row.id, branchId: row.branch_id, branchName: row.branch_name, name: row.name, birthPlace: row.birth_place, birthDate: row.birth_date,
  address: row.address, parentName: row.parent_name, parentPhone: row.parent_phone, grade: row.grade, level: levelOf(row.grade),
  teacherId: row.teacher_id, teacherName: row.teacher_name, status: row.status, archived: row.archived_at !== null,
  registeredOn: row.registered_on, createdAt: row.created_at,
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

/** Pusat and cabang only; everyone else is refused. */
function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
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

/** Registers a student: the row, the registration fee as a cash entry (when above 0), and this month's bill when a tariff matches. */
export function registerStudent(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): StudentChange | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const input = parseRegistration(value, getSetting(sql, 'bimbel.registrationFee'))
  if (isError(input)) return input
  const date = today(sql)
  const id = sql.exec<{ id: number }>(`INSERT INTO bimbel_students (branch_id, name, birth_place, birth_date, address, parent_name, parent_phone, grade, status, registered_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?) RETURNING id`, scope.branch.id, input.name, input.birthPlace, input.birthDate, input.address, input.parentName, input.parentPhone, input.grade, date).one().id
  const notices: string[] = []
  const paid = input.fee - input.discount
  if (paid > 0) {
    sql.exec(`INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, recorded_by) VALUES (?, ?, 'masuk', 'Pendaftaran', ?, ?, 'pendaftaran', ?, ?)`,
      scope.branch.id, date, paid, `Pendaftaran ${input.name}`, id, userId)
  }
  const year = yearOf(date); const month = monthOf(date)
  const tariff = tariffFor(sql, input.grade, firstOfMonth(year, month))
  if (tariff) insertBill(sql, scope.branch.id, id, year, month, tariff)
  else notices.push(`Tarif jenjang ${levelOf(input.grade)} belum diatur, jadi tagihan bulan ini belum dibuat.`)
  return { student: reload(sql, actor, id), notices }
}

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
  return { student: reload(sql, actor, id), notices }
}

export function setStatus(sql: SqlStorage, userId: number, id: number, value: unknown): StudentChange | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = find(sql, actor, id)
  if (!current) return notFound('Siswa')
  const status = (value && typeof value === 'object' ? (value as Record<string, unknown>).status : undefined) as StudentStatus
  if (!STUDENT_STATUSES.includes(status)) return invalid('Status tidak valid.')
  const notices: string[] = []
  if (status !== current.status) {
    sql.exec('UPDATE bimbel_students SET status = ? WHERE id = ?', status, id)
    if (status === 'keluar') {
      if (current.teacher_id !== null) notices.push('Guru dilepas dari siswa ini dan sesinya dihapus.')
      unassign(sql, id)
    } else if (status === 'aktif') {
      const notice = recheckTeacher(sql, factsOf(sql, id))
      if (notice) notices.push(notice)
    }
    if (status === 'keluar' || current.status === 'keluar') {
      writeAudit(sql, actor, { action: status === 'keluar' ? 'Siswa keluar' : 'Siswa aktif kembali', branchId: current.branch_id, detail: { studentId: id, name: current.name } })
    }
  }
  return { student: reload(sql, actor, id), notices }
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
  return { student: reload(sql, actor, id), notices }
}

// ---------- Yearly promotion ----------

type PromotionRow = { id: number; grade: number; teacher_id: number | null }

function promotionPlan(sql: SqlStorage, branchId: number) {
  const date = today(sql)
  const schoolYear = schoolYearOf(date)
  const done = sql.exec('SELECT 1 FROM bimbel_promotions WHERE branch_id = ? AND school_year = ?', branchId, schoolYear).toArray().length > 0
  const rows = sql.exec<PromotionRow>("SELECT id, grade, teacher_id FROM bimbel_students WHERE branch_id = ? AND archived_at IS NULL AND status = 'aktif'", branchId).toArray()
  const onLeave = sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE branch_id = ? AND archived_at IS NULL AND status = 'cuti'", branchId).one().n
  const graduating = rows.filter(row => row.grade === 12)
  const moving = rows.filter(row => row.grade < 12)
  const losing = moving.filter(row => row.teacher_id !== null && !teachesLevel(sql, row.teacher_id, levelOf(row.grade + 1)))
  return { schoolYear, done, graduating, moving, losing, onLeave }
}

export function promotionPreview(sql: SqlStorage, userId: number, branchId: number | null): PromotionPreview | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const plan = promotionPlan(sql, scope.branch!.id)
  return { schoolYear: plan.schoolYear, done: plan.done, promote: plan.moving.length, graduate: plan.graduating.length, unassign: plan.losing.length + plan.graduating.filter(row => row.teacher_id !== null).length, onLeave: plan.onLeave }
}

export function promote(sql: SqlStorage, userId: number, branchId: number | null): PromotionPreview | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const branch = scope.branch!
  const plan = promotionPlan(sql, branch.id)
  if (plan.done) return conflict(`Kenaikan kelas tahun ajaran ${plan.schoolYear} sudah dijalankan untuk cabang ${branch.name}.`)
  let unassigned = 0
  for (const row of plan.graduating) {
    sql.exec("UPDATE bimbel_students SET status = 'keluar' WHERE id = ?", row.id)
    if (row.teacher_id !== null) unassigned++
    unassign(sql, row.id)
  }
  const losing = new Set(plan.losing.map(row => row.id))
  for (const row of plan.moving) {
    sql.exec('UPDATE bimbel_students SET grade = grade + 1 WHERE id = ?', row.id)
    if (losing.has(row.id)) { unassign(sql, row.id); unassigned++ }
  }
  sql.exec('INSERT INTO bimbel_promotions (branch_id, school_year, promoted, graduated, unassigned) VALUES (?, ?, ?, ?, ?)',
    branch.id, plan.schoolYear, plan.moving.length, plan.graduating.length, unassigned)
  writeAudit(sql, actor, { action: 'Kenaikan kelas', branchId: branch.id, detail: { schoolYear: plan.schoolYear, promoted: plan.moving.length, graduated: plan.graduating.length, unassigned } })
  return { schoolYear: plan.schoolYear, done: true, promote: plan.moving.length, graduate: plan.graduating.length, unassign: unassigned, onLeave: plan.onLeave }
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

/** Saves every row or none. Imported students are existing ones: no registration entry and no bill. */
export function importStudents(sql: SqlStorage, userId: number, branchId: number | null, records: unknown): { created: number } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const parsed = parseStudentRows(records)
  if (isError(parsed)) return parsed
  if ('issues' in parsed) return invalid(`${parsed.issues.length} sel perlu diperbaiki: ${parsed.issues[0]!.message}`)
  const date = today(sql)
  for (const input of parsed.rows) {
    sql.exec(`INSERT INTO bimbel_students (branch_id, name, birth_place, birth_date, address, parent_name, parent_phone, grade, status, registered_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aktif', ?)`, scope.branch.id, input.name, input.birthPlace, input.birthDate, input.address, input.parentName, input.parentPhone, input.grade, date)
  }
  writeAudit(sql, actor, { action: 'Siswa diimpor', branchId: scope.branch.id, detail: { count: parsed.rows.length } })
  return { created: parsed.rows.length }
}

