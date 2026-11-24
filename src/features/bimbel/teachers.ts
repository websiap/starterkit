import type { ListPage } from '@/features/list/contract'
import { hashPassword, insertAccount, loginValue, validPassword } from '@/features/auth/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { actorOf, allow, branchOf, reaches, scopeBranch, type Actor } from './access'
import { quota, unassign } from './assignment'
import { writeAudit } from './audit'
import {
  asRecord, conflict, invalid, isError, levelOf, notFound, parseId, parseTeacher, parseTeacherRows,
  type BimbelError, type ImportIssueRow, type Level, type MyStudent, type Teacher, type TeacherDetail, type TeacherInput, type TeacherStudent, type StudentStatus,
} from './contract'

// Teachers (SPEC 4.4, 4.5). Pusat manages all; a branch admin manages a teacher only when the teacher teaches at their
// branch, and may create teachers only for their own branch. Another branch's teacher answers 404.

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = {
  id: number; user_id: number | null; username: string | null; name: string; phone: string; employee_no: string | null; birth_date: string | null
  address: string; active: number; levels: string; branches: string; students: number
}

const COLUMNS = `t.id, t.user_id, u.username, t.name, t.phone, t.employee_no, t.birth_date, t.address, t.active,
  (SELECT json_group_array(level) FROM bimbel_teacher_levels WHERE teacher_id = t.id) AS levels,
  (SELECT json_group_array(json_object('id', b.id, 'name', b.name)) FROM bimbel_teacher_branches tb JOIN bimbel_branches b ON b.id = tb.branch_id WHERE tb.teacher_id = t.id) AS branches,
  (SELECT count(*) FROM bimbel_students s WHERE s.teacher_id = t.id AND s.status = 'aktif' AND s.archived_at IS NULL) AS students`
const FROM = 'bimbel_teachers t LEFT JOIN users u ON u.id = t.user_id'

const LEVEL_ORDER: Level[] = ['TK', 'SD', 'SMP', 'SMA']

function teacher(row: Row, limit: number): Teacher {
  const levels = (JSON.parse(row.levels) as Level[]).sort((a, b) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b))
  const branches = (JSON.parse(row.branches) as { id: number; name: string }[]).sort((a, b) => a.name.localeCompare(b.name))
  return {
    id: row.id, userId: row.user_id, username: row.username, name: row.name, phone: row.phone, employeeNo: row.employee_no, birthDate: row.birth_date,
    address: row.address, active: row.active === 1, levels, branches, students: row.students, quota: limit,
  }
}

const TEACHER_LIST: ListSpec = {
  search: 't.name',
  sort: { name: 't.name COLLATE NOCASE', students: 'students' },
  defaultSort: 'name',
  facets: {
    status: { column: 't.active', values: { aktif: 1, nonaktif: 0 } },
  },
  tieBreaker: 't.id',
}

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

/** A teacher the actor may manage: pusat any, a branch admin one that teaches at their branch. */
function findTeacher(sql: SqlStorage, actor: Actor, id: number): Row | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE t.id = ?`, id).toArray()[0]
  if (!row) return null
  if (actor.role === 'cabang' && !sql.exec('SELECT 1 FROM bimbel_teacher_branches WHERE teacher_id = ? AND branch_id = ?', id, actor.branchId).toArray().length) return null
  return row
}

const reload = (sql: SqlStorage, actor: Actor, id: number) => teacher(findTeacher(sql, actor, id)!, quota(sql))

/** `search`: q, sort, page, size, status (aktif, nonaktif), level (tk, sd, smp, sma), cabang (teaches at). */
export function listTeachers(sql: SqlStorage, userId: number, search: string): ListPage<Teacher> | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('cabang')
  const branchId = requested ? parseId(requested) : null
  if (requested && branchId === null) return invalid('Cabang tidak valid.')
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const where: string[] = ['1 = 1']
  const values: SqlStorageValue[] = []
  if (scope.branch) { where.push('EXISTS (SELECT 1 FROM bimbel_teacher_branches x WHERE x.teacher_id = t.id AND x.branch_id = ?)'); values.push(scope.branch.id) }
  const level = params.get('level')?.toUpperCase()
  if (level && LEVEL_ORDER.includes(level as Level)) { where.push('EXISTS (SELECT 1 FROM bimbel_teacher_levels y WHERE y.teacher_id = t.id AND y.level = ?)'); values.push(level) }
  const limit = quota(sql)
  const page = listPage<Row>(sql, FROM, COLUMNS, TEACHER_LIST, parseListQuery(params, TEACHER_LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(row => teacher(row, limit)), total: page.total }
}

export function getTeacher(sql: SqlStorage, userId: number, id: number): TeacherDetail | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = findTeacher(sql, actor, id)
  if (!row) return notFound('Guru')
  const students = sql.exec<{ id: number; name: string; grade: number; status: StudentStatus; branch_id: number; branch_name: string }>(
    `SELECT s.id, s.name, s.grade, s.status, s.branch_id, b.name AS branch_name FROM bimbel_students s JOIN bimbel_branches b ON b.id = s.branch_id
     WHERE s.teacher_id = ? AND s.archived_at IS NULL AND s.status <> 'keluar' ORDER BY s.name COLLATE NOCASE`, id).toArray()
  const studentList: TeacherStudent[] = students.filter(s => reaches(actor, s.branch_id)).map(s => ({ id: s.id, name: s.name, grade: s.grade, level: levelOf(s.grade), status: s.status, branchId: s.branch_id, branchName: s.branch_name }))
  return { ...teacher(row, quota(sql)), studentList }
}

/** The branches a new or edited teacher teaches at: a branch admin only ever their own; pusat the ones named, all of which must exist. */
function branchesFor(sql: SqlStorage, actor: Actor, wanted: number[]): number[] | BimbelError {
  if (actor.role === 'cabang') return [actor.branchId!]
  for (const id of wanted) if (!branchOf(sql, id)) return notFound('Cabang')
  return wanted
}

function employeeTaken(sql: SqlStorage, employeeNo: string | null, exceptId = 0) {
  return employeeNo !== null && sql.exec('SELECT 1 FROM bimbel_teachers WHERE employee_no = ? AND id <> ?', employeeNo, exceptId).toArray().length > 0
}

export function createTeacher(sql: SqlStorage, userId: number, value: unknown): Teacher | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const input = parseTeacher(value, actor.role === 'pusat')
  if (isError(input)) return input
  const branches = branchesFor(sql, actor, input.branchIds)
  if (isError(branches)) return branches
  if (employeeTaken(sql, input.employeeNo)) return conflict(`Nomor induk ${input.employeeNo} sudah dipakai guru lain.`)
  const id = insertTeacher(sql, input, branches)
  writeAudit(sql, actor, { action: 'Guru dibuat', branchId: actor.branchId ?? branches[0], detail: { teacherId: id, name: input.name } })
  return reload(sql, actor, id)
}

function insertTeacher(sql: SqlStorage, input: TeacherInput, branches: number[]): number {
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_teachers (name, phone, employee_no, birth_date, address) VALUES (?, ?, ?, ?, ?) RETURNING id',
    input.name, input.phone, input.employeeNo, input.birthDate, input.address).one().id
  for (const level of input.levels) sql.exec('INSERT INTO bimbel_teacher_levels (teacher_id, level) VALUES (?, ?)', id, level)
  for (const branch of branches) sql.exec('INSERT INTO bimbel_teacher_branches (teacher_id, branch_id) VALUES (?, ?)', id, branch)
  return id
}

export function updateTeacher(sql: SqlStorage, userId: number, id: number, value: unknown): Teacher | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = findTeacher(sql, actor, id)
  if (!current) return notFound('Guru')
  const input = parseTeacher(value, actor.role === 'pusat')
  if (isError(input)) return input
  const currentLevels = new Set(teacher(current, 0).levels)
  const currentBranches = teacher(current, 0).branches.map(branch => branch.id)
  const branches = actor.role === 'pusat' ? branchesFor(sql, actor, input.branchIds) : currentBranches
  if (isError(branches)) return branches
  if (employeeTaken(sql, input.employeeNo, id)) return conflict(`Nomor induk ${input.employeeNo} sudah dipakai guru lain.`)
  // Dropping a level or a branch the teacher still has students for would leave them assigned against the rules.
  for (const level of currentLevels) {
    if (input.levels.includes(level)) continue
    const n = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM bimbel_students WHERE teacher_id = ? AND archived_at IS NULL AND status <> 'keluar' AND ${levelSql()} = ?`, id, level).one().n
    if (n > 0) return conflict(`Guru ${current.name} masih mengajar ${n} siswa jenjang ${level}. Lepas siswanya dulu.`)
  }
  for (const branch of currentBranches) {
    if (branches.includes(branch)) continue
    const n = sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE teacher_id = ? AND branch_id = ? AND archived_at IS NULL AND status <> 'keluar'", id, branch).one().n
    if (n > 0) return conflict(`Guru ${current.name} masih mengajar ${n} siswa di cabang itu. Lepas siswanya dulu.`)
    const sessions = sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_sessions WHERE teacher_id = ? AND branch_id = ?', id, branch).one().n
    if (sessions > 0) return conflict(`Guru ${current.name} masih punya ${sessions} sesi di cabang itu. Hapus sesinya dulu.`)
  }
  sql.exec('UPDATE bimbel_teachers SET name = ?, phone = ?, employee_no = ?, birth_date = ?, address = ? WHERE id = ?',
    input.name, input.phone, input.employeeNo, input.birthDate, input.address, id)
  sql.exec('DELETE FROM bimbel_teacher_levels WHERE teacher_id = ?', id)
  for (const level of input.levels) sql.exec('INSERT INTO bimbel_teacher_levels (teacher_id, level) VALUES (?, ?)', id, level)
  sql.exec('DELETE FROM bimbel_teacher_branches WHERE teacher_id = ?', id)
  for (const branch of branches) sql.exec('INSERT INTO bimbel_teacher_branches (teacher_id, branch_id) VALUES (?, ?)', id, branch)
  return reload(sql, actor, id)
}

const levelSql = () => "CASE WHEN grade = 0 THEN 'TK' WHEN grade <= 6 THEN 'SD' WHEN grade <= 9 THEN 'SMP' ELSE 'SMA' END"

/** Deactivating removes the students' assignment (and their sessions), keeps history and deactivates the linked account. */
export function setTeacherActive(sql: SqlStorage, userId: number, id: number, value: unknown): Teacher | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = findTeacher(sql, actor, id)
  if (!current) return notFound('Guru')
  const active = asRecord(value)?.active
  if (typeof active !== 'boolean') return invalid('Status tidak valid.')
  if (active === (current.active === 1)) return reload(sql, actor, id)
  sql.exec('UPDATE bimbel_teachers SET active = ? WHERE id = ?', active ? 1 : 0, id)
  if (!active) {
    for (const student of sql.exec<{ id: number }>('SELECT id FROM bimbel_students WHERE teacher_id = ?', id).toArray()) unassign(sql, student.id)
    sql.exec('DELETE FROM bimbel_sessions WHERE teacher_id = ?', id)
  }
  if (current.user_id !== null) {
    sql.exec('UPDATE users SET active = ? WHERE id = ?', active ? 1 : 0, current.user_id)
    if (!active) sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', current.user_id)
  }
  writeAudit(sql, actor, { action: active ? 'Guru diaktifkan' : 'Guru dinonaktifkan', branchId: actor.branchId, detail: { teacherId: id, name: current.name } })
  return reload(sql, actor, id)
}

// ---------- Accounts ----------

/** `Buat akun`: a `member` linked to the teacher. The username defaults to the employee number (lowercased). */
export async function createTeacherAccount(storage: Storage, pepper: string, userId: number, id: number, value: unknown): Promise<Teacher | BimbelError> {
  const first = manager(storage.sql, userId)
  if (isError(first)) return first
  const input = asRecord(value)
  if (!input || !validPassword(input.password)) return invalid('Kata sandi awal tidak memenuhi aturan panjang (12–128 karakter).')
  const hash = await hashPassword(input.password, pepper)
  return storage.transactionSync(() => {
    const actor = manager(storage.sql, userId)
    if (isError(actor)) return actor
    const current = findTeacher(storage.sql, actor, id)
    if (!current) return notFound('Guru')
    if (current.user_id !== null) return conflict('Guru ini sudah punya akun.')
    if (current.active !== 1) return conflict('Guru tidak aktif.')
    const typed = typeof input.username === 'string' && input.username.trim() ? input.username : current.employee_no
    const username = loginValue(typed)
    if (!username) return invalid('Isi username (3–40 karakter: huruf kecil, angka, _ atau -) atau nomor induk guru.')
    const account = insertAccount(storage.sql, username, hash, 'member')
    if ('error' in account) return account as BimbelError
    storage.sql.exec('UPDATE bimbel_teachers SET user_id = ? WHERE id = ?', account.user.id, id)
    writeAudit(storage.sql, actor, { action: 'Akun guru dibuat', branchId: actor.branchId, detail: { teacherId: id, username } })
    return reload(storage.sql, actor, id)
  })
}

export async function resetTeacherPassword(storage: Storage, pepper: string, userId: number, id: number, value: unknown): Promise<{ ok: true } | BimbelError> {
  const first = manager(storage.sql, userId)
  if (isError(first)) return first
  const input = asRecord(value)
  if (!input || !validPassword(input.password)) return invalid('Kata sandi baru tidak memenuhi aturan panjang (12–128 karakter).')
  const hash = await hashPassword(input.password, pepper)
  return storage.transactionSync(() => {
    const actor = manager(storage.sql, userId)
    if (isError(actor)) return actor
    const current = findTeacher(storage.sql, actor, id)
    if (!current) return notFound('Guru')
    if (current.user_id === null) return conflict('Guru ini belum punya akun.')
    storage.sql.exec('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hash, current.user_id)
    storage.sql.exec('DELETE FROM auth_sessions WHERE user_id = ?', current.user_id)
    writeAudit(storage.sql, actor, { action: 'Kata sandi guru direset', branchId: actor.branchId, detail: { teacherId: id, username: current.username } })
    return { ok: true }
  })
}

// ---------- Import ----------

export function previewTeacherImport(sql: SqlStorage, userId: number, branchId: number | null, records: unknown): { issues: ImportIssueRow[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const parsed = parseTeacherRows(records)
  if (isError(parsed)) return parsed
  const issues: ImportIssueRow[] = 'issues' in parsed ? [...parsed.issues] : []
  // A number already in use is reported on rows that are otherwise fine, even when other rows have issues.
  ;(records as unknown[]).forEach((record, index) => {
    const one = parseTeacherRows([record])
    if ('rows' in one && employeeTaken(sql, one.rows[0]!.employeeNo)) issues.push({ row: index, field: 'employeeNo', message: `Nomor induk ${one.rows[0]!.employeeNo} sudah dipakai guru lain.` })
  })
  return { issues }
}

export function importTeachers(sql: SqlStorage, userId: number, branchId: number | null, records: unknown): { created: number } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const checked = previewTeacherImport(sql, userId, branchId, records)
  if (isError(checked)) return checked
  if (checked.issues.length) return invalid(`${checked.issues.length} sel perlu diperbaiki: ${checked.issues[0]!.message}`)
  const parsed = parseTeacherRows(records) as { rows: TeacherInput[] }
  for (const row of parsed.rows) insertTeacher(sql, row, [scope.branch!.id])
  writeAudit(sql, actor, { action: 'Guru diimpor', branchId: scope.branch!.id, detail: { count: parsed.rows.length } })
  return { created: parsed.rows.length }
}

// ---------- A teacher's own view ----------

/** The teacher's students: name, class, level, status. Never the parent's phone or any billing. */
export function myStudents(sql: SqlStorage, userId: number): { items: MyStudent[] } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'guru')
  if (denied) return denied
  const rows = sql.exec<{ id: number; name: string; grade: number; status: StudentStatus; branch_name: string }>(
    `SELECT s.id, s.name, s.grade, s.status, b.name AS branch_name FROM bimbel_students s JOIN bimbel_branches b ON b.id = s.branch_id
     WHERE s.teacher_id = ? AND s.archived_at IS NULL AND s.status <> 'keluar' ORDER BY s.name COLLATE NOCASE`, actor.teacherId).toArray()
  return { items: rows.map(row => ({ id: row.id, name: row.name, grade: row.grade, level: levelOf(row.grade), status: row.status, branchName: row.branch_name })) }
}

