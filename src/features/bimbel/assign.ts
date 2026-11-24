import { actorOf, allow, reaches, scopeBranch, type Actor } from './access'
import { cannotTeach, load, quota, unassign, type StudentFacts } from './assignment'
import { writeAudit } from './audit'
import { asRecord, conflict, invalid, isError, levelOf, notFound, parseId, type AssignResult, type AutoProposal, type BimbelError, type Level } from './contract'

// Assigning students to teachers (SPEC 4.4). Every rule is checked in the same write that assigns; a batch assigns what
// it can and reports one line per student it could not.

type StudentRow = StudentFacts & { name: string }

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

function studentOf(sql: SqlStorage, actor: Actor, id: number): StudentRow | null {
  const row = sql.exec<StudentRow>('SELECT id, name, branch_id, grade, status, archived_at, teacher_id FROM bimbel_students WHERE id = ?', id).toArray()[0]
  return row && reaches(actor, row.branch_id) ? row : null
}

/** Why a student cannot be assigned at all (before looking at the teacher), or null. */
function unassignable(student: StudentRow): string | null {
  if (student.archived_at !== null) return 'Siswa sudah diarsipkan.'
  if (student.status === 'keluar') return 'Siswa sudah keluar.'
  return null
}

function assignOne(sql: SqlStorage, actor: Actor, student: StudentRow, teacherId: number): BimbelError | null {
  const blocked = unassignable(student)
  if (blocked) return conflict(blocked)
  if (student.teacher_id === teacherId) return null
  const problem = cannotTeach(sql, teacherId, student)
  if (problem) return problem
  // A teacher swapped out loses the student's sessions together with the assignment.
  if (student.teacher_id !== null) unassign(sql, student.id)
  sql.exec('UPDATE bimbel_students SET teacher_id = ? WHERE id = ?', teacherId, student.id)
  return null
}

export function assignStudent(sql: SqlStorage, userId: number, studentId: number, value: unknown): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const teacherId = parseId(asRecord(value)?.teacherId)
  if (teacherId === null) return invalid('Pilih guru.')
  if (!teacherVisible(sql, actor, teacherId)) return notFound('Guru')
  const problem = assignOne(sql, actor, student, teacherId)
  if (problem) return problem
  writeAudit(sql, actor, { action: 'Guru ditugaskan', branchId: student.branch_id, detail: { studentId, teacherId } })
  return { ok: true }
}

/** A branch admin sees a teacher only when the teacher teaches at their branch; the other branch's answers 404. */
function teacherVisible(sql: SqlStorage, actor: Actor, teacherId: number): boolean {
  if (!sql.exec('SELECT 1 FROM bimbel_teachers WHERE id = ?', teacherId).toArray().length) return false
  return actor.role === 'pusat' || sql.exec('SELECT 1 FROM bimbel_teacher_branches WHERE teacher_id = ? AND branch_id = ?', teacherId, actor.branchId).toArray().length > 0
}

export function unassignStudent(sql: SqlStorage, userId: number, studentId: number): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  if (student.teacher_id !== null) {
    unassign(sql, studentId)
    writeAudit(sql, actor, { action: 'Guru dilepas', branchId: student.branch_id, detail: { studentId, teacherId: student.teacher_id } })
  }
  return { ok: true }
}

/** `{ teacherId, studentIds }`: assigns what it can, never past the quota, and lists the rest with the reason. */
export function batchAssign(sql: SqlStorage, userId: number, value: unknown): AssignResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const input = asRecord(value)
  const teacherId = parseId(input?.teacherId)
  const studentIds = Array.isArray(input?.studentIds) ? input!.studentIds.map(parseId) : null
  if (teacherId === null || !studentIds || studentIds.length === 0 || studentIds.length > 200 || studentIds.includes(null)) return invalid('Pilih guru dan minimal satu siswa (paling banyak 200).')
  if (!teacherVisible(sql, actor, teacherId)) return notFound('Guru')
  const result: AssignResult = { assigned: 0, failed: [] }
  for (const id of new Set(studentIds as number[])) {
    const student = studentOf(sql, actor, id)
    if (!student) { result.failed.push({ studentId: id, name: `Siswa #${id}`, message: 'Siswa tidak ditemukan.' }); continue }
    const problem = assignOne(sql, actor, student, teacherId)
    if (problem) result.failed.push({ studentId: id, name: student.name, message: problem.error })
    else result.assigned++
  }
  if (result.assigned) writeAudit(sql, actor, { action: 'Guru ditugaskan (massal)', branchId: actor.branchId, detail: { teacherId, assigned: result.assigned, failed: result.failed.length } })
  return result
}

// ---------- Automatic assignment ----------

const LEVEL_ORDER: Level[] = ['SMA', 'SMP', 'TK', 'SD']

/** The proposal for one branch: unassigned active students, scarcer levels first, each to the eligible teacher with the fewest students. */
export function autoPreview(sql: SqlStorage, userId: number, branchId: number | null): AutoProposal | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  return propose(sql, scope.branch!.id)
}

function propose(sql: SqlStorage, branchId: number): AutoProposal {
  const limit = quota(sql)
  const teachers = sql.exec<{ id: number; name: string }>(`SELECT t.id, t.name FROM bimbel_teachers t JOIN bimbel_teacher_branches tb ON tb.teacher_id = t.id AND tb.branch_id = ?
    WHERE t.active = 1 ORDER BY t.name COLLATE NOCASE`, branchId).toArray()
  const levels = new Map(teachers.map(t => [t.id, new Set(sql.exec<{ level: Level }>('SELECT level FROM bimbel_teacher_levels WHERE teacher_id = ?', t.id).toArray().map(row => row.level))]))
  const counts = new Map(teachers.map(t => [t.id, load(sql, t.id)]))
  const students = sql.exec<{ id: number; name: string; grade: number }>("SELECT id, name, grade FROM bimbel_students WHERE branch_id = ? AND teacher_id IS NULL AND status = 'aktif' AND archived_at IS NULL", branchId).toArray()
    .map(s => ({ ...s, level: levelOf(s.grade) }))
    .sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) || a.name.localeCompare(b.name) || a.id - b.id)
  const proposal: AutoProposal = { items: [], skipped: [] }
  for (const student of students) {
    const eligible = teachers.filter(t => levels.get(t.id)!.has(student.level) && counts.get(t.id)! < limit)
      .sort((a, b) => counts.get(a.id)! - counts.get(b.id)! || a.name.localeCompare(b.name))
    const pick = eligible[0]
    if (!pick) {
      const anyTeaches = teachers.some(t => levels.get(t.id)!.has(student.level))
      proposal.skipped.push({ studentId: student.id, studentName: student.name, level: student.level, message: anyTeaches ? 'Semua guru jenjang ini sudah penuh.' : `Belum ada guru jenjang ${student.level} di cabang ini.` })
      continue
    }
    counts.set(pick.id, counts.get(pick.id)! + 1)
    proposal.items.push({ studentId: student.id, studentName: student.name, level: student.level, teacherId: pick.id, teacherName: pick.name })
  }
  return proposal
}

/** `{ items: [{ studentId, teacherId }] }` from the preview: every pair is checked again and skipped when it no longer holds. */
export function autoApply(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): AssignResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const items = asRecord(value)?.items
  if (!Array.isArray(items) || items.length === 0 || items.length > 1000) return invalid('Tidak ada pembagian untuk diterapkan.')
  const result: AssignResult = { assigned: 0, failed: [] }
  for (const item of items) {
    const pair = asRecord(item)
    const studentId = parseId(pair?.studentId); const teacherId = parseId(pair?.teacherId)
    if (studentId === null || teacherId === null) return invalid('Pembagian tidak valid.')
    const student = studentOf(sql, actor, studentId)
    if (!student || student.branch_id !== scope.branch!.id) { result.failed.push({ studentId, name: `Siswa #${studentId}`, message: 'Siswa tidak ditemukan di cabang ini.' }); continue }
    if (student.teacher_id !== null) { result.failed.push({ studentId, name: student.name, message: 'Siswa sudah punya guru.' }); continue }
    const problem = assignOne(sql, actor, student, teacherId)
    if (problem) result.failed.push({ studentId, name: student.name, message: problem.error })
    else result.assigned++
  }
  if (result.assigned) writeAudit(sql, actor, { action: 'Bagi otomatis', branchId: scope.branch!.id, detail: { assigned: result.assigned, skipped: result.failed.length } })
  return result
}
