import { getSetting } from '@/features/settings/read'
import { WEEKDAY_NAMES } from './settings'
import { activeBranch, actorOf, allow, reaches, scopeBranch, type Actor } from './access'
import { teachesAt } from './assignment'
import { writeAudit } from './audit'
import {
  asRecord, clock, conflict, invalid, isError, notFound, overlaps, parseId, parseSession,
  type BimbelError, type Session, type SessionInput,
} from './contract'

// The weekly schedule (SPEC 5). All rules are checked in the write that saves the session.

type Row = {
  id: number; branch_id: number; branch_name: string; teacher_id: number; teacher_name: string
  student_id: number | null; student_name: string | null; weekday: number; start_min: number; end_min: number
}

const FROM = `bimbel_sessions x JOIN bimbel_branches b ON b.id = x.branch_id JOIN bimbel_teachers t ON t.id = x.teacher_id
  LEFT JOIN bimbel_students s ON s.id = x.student_id`
const COLUMNS = `x.id, x.branch_id, b.name AS branch_name, x.teacher_id, t.name AS teacher_name, x.student_id, s.name AS student_name, x.weekday, x.start_min, x.end_min`

const session = (row: Row): Session => ({
  id: row.id, branchId: row.branch_id, branchName: row.branch_name, teacherId: row.teacher_id, teacherName: row.teacher_name,
  studentId: row.student_id, studentName: row.student_name, weekday: row.weekday, startMin: row.start_min, endMin: row.end_min,
})

export const lessonDays = (sql: SqlStorage) => getSetting(sql, 'bimbel.weekdays').map(Number)

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

const slot = (weekday: number, startMin: number, endMin: number) => `${WEEKDAY_NAMES[weekday]} ${clock(startMin)}–${clock(endMin)}`

/** Sessions of a branch (one branch for a branch admin; the central admin names one or sees all), optionally one teacher's. */
export function listSessions(sql: SqlStorage, userId: number, branchId: number | null, teacherId: number | null): { items: Session[]; weekdays: number[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const where: string[] = ['1 = 1']
  const values: SqlStorageValue[] = []
  if (scope.branch) { where.push('x.branch_id = ?'); values.push(scope.branch.id) }
  if (teacherId !== null) { where.push('x.teacher_id = ?'); values.push(teacherId) }
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE ${where.join(' AND ')} ORDER BY x.weekday, x.start_min, t.name COLLATE NOCASE`, ...values).toArray()
  return { items: rows.map(session), weekdays: lessonDays(sql) }
}

/** A teacher's own week across branches, in weekday and time order. */
export function mySchedule(sql: SqlStorage, userId: number): { items: Session[]; weekdays: number[] } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'guru')
  if (denied) return denied
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.teacher_id = ? ORDER BY x.weekday, x.start_min`, actor.teacherId).toArray()
  return { items: rows.map(session), weekdays: lessonDays(sql) }
}

/** Every rule of SPEC 5 for `input` in branch `branchId`; `exceptId` is the session being moved. */
function check(sql: SqlStorage, branchId: number, input: SessionInput, exceptId: number): BimbelError | null {
  if (!lessonDays(sql).includes(input.weekday)) return invalid(`${WEEKDAY_NAMES[input.weekday]} bukan hari belajar.`, { weekday: `${WEEKDAY_NAMES[input.weekday]} bukan hari belajar.` })
  const teacher = sql.exec<{ name: string; active: number }>('SELECT name, active FROM bimbel_teachers WHERE id = ?', input.teacherId).toArray()[0]
  if (!teacher) return notFound('Guru')
  if (teacher.active !== 1) return conflict(`Guru ${teacher.name} tidak aktif.`)
  if (!teachesAt(sql, input.teacherId, branchId)) return conflict(`Guru ${teacher.name} tidak mengajar di cabang ini.`)
  if (input.studentId !== null) {
    const student = sql.exec<{ name: string; branch_id: number; status: string; archived_at: string | null }>('SELECT name, branch_id, status, archived_at FROM bimbel_students WHERE id = ?', input.studentId).toArray()[0]
    if (!student || student.branch_id !== branchId) return notFound('Siswa')
    if (student.status !== 'aktif' || student.archived_at !== null) return conflict(`Siswa ${student.name} tidak aktif.`)
    const clash = sql.exec<{ start_min: number; end_min: number }>('SELECT start_min, end_min FROM bimbel_sessions WHERE student_id = ? AND weekday = ? AND id <> ?', input.studentId, input.weekday, exceptId).toArray()
      .find(other => overlaps(input, { startMin: other.start_min, endMin: other.end_min }))
    if (clash) return conflict(`Jadwal bentrok: ${student.name} sudah punya sesi ${slot(input.weekday, clash.start_min, clash.end_min)}.`)
  }
  const other = sql.exec<{ start_min: number; end_min: number; branch_name: string }>(
    `SELECT x.start_min, x.end_min, b.name AS branch_name FROM bimbel_sessions x JOIN bimbel_branches b ON b.id = x.branch_id WHERE x.teacher_id = ? AND x.weekday = ? AND x.id <> ?`,
    input.teacherId, input.weekday, exceptId).toArray().find(row => overlaps(input, { startMin: row.start_min, endMin: row.end_min }))
  if (other) return conflict(`Jadwal bentrok: ${teacher.name} sudah mengajar ${slot(input.weekday, other.start_min, other.end_min)} di ${other.branch_name}.`)
  return null
}

export function createSession(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): Session | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const input = parseSession(value)
  if (isError(input)) return input
  const problem = check(sql, scope.branch.id, input, 0)
  if (problem) return problem
  const id = sql.exec<{ id: number }>('INSERT INTO bimbel_sessions (branch_id, teacher_id, student_id, weekday, start_min, end_min) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    scope.branch.id, input.teacherId, input.studentId, input.weekday, input.startMin, input.endMin).one().id
  return session(sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).one())
}

function owned(sql: SqlStorage, actor: Actor, id: number): Row | null {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).toArray()[0]
  return row && reaches(actor, row.branch_id) ? row : null
}

/** Moves or edits a session: the same rules, ignoring the session itself. The branch stays. */
export function updateSession(sql: SqlStorage, userId: number, id: number, value: unknown): Session | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const current = owned(sql, actor, id)
  if (!current) return notFound('Sesi')
  const input = parseSession(value)
  if (isError(input)) return input
  const problem = check(sql, current.branch_id, input, id)
  if (problem) return problem
  sql.exec('UPDATE bimbel_sessions SET teacher_id = ?, student_id = ?, weekday = ?, start_min = ?, end_min = ? WHERE id = ?', input.teacherId, input.studentId, input.weekday, input.startMin, input.endMin, id)
  return session(sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE x.id = ?`, id).one())
}

export function deleteSession(sql: SqlStorage, userId: number, id: number): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  if (!owned(sql, actor, id)) return notFound('Sesi')
  sql.exec('DELETE FROM bimbel_sessions WHERE id = ?', id)
  return { ok: true }
}

// ---------- Lesson days setting ----------

/** `{ weekdays: [1..7] }`. Turning a day off is refused while sessions remain on it. Central admin only. */
export function saveLessonDays(sql: SqlStorage, userId: number, value: unknown): { weekdays: number[] } | BimbelError {
  const actor = actorOf(sql, userId)
  const denied = allow(actor, 'pusat')
  if (denied) return denied
  const raw = asRecord(value)?.weekdays
  const days = Array.isArray(raw) ? [...new Set(raw.map(parseId))] : []
  if (!days.length || days.some(day => day === null || day > 7)) return invalid('Pilih minimal satu hari belajar.')
  const keep = new Set(days as number[])
  for (const day of lessonDays(sql)) {
    if (keep.has(day)) continue
    if (sql.exec('SELECT 1 FROM bimbel_sessions WHERE weekday = ? LIMIT 1', day).toArray().length) {
      return conflict(`Masih ada sesi di hari ${WEEKDAY_NAMES[day]}. Pindahkan atau hapus sesinya dulu.`)
    }
  }
  const sorted = [...keep].sort((a, b) => a - b)
  sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('bimbel.weekdays', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, JSON.stringify(sorted.map(String)), userId)
  writeAudit(sql, actor, { action: 'Hari belajar diubah', detail: { weekdays: sorted } })
  return { weekdays: sorted }
}
