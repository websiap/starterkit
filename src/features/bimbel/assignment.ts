import { getSetting } from '@/features/settings/read'
import { conflict, levelOf, type BimbelError, type Level } from './contract'

// Teacher and student assignment rules (SPEC 4.4), shared by assigning, status changes, grade changes and promotion.
// Everything here runs inside a write that also changes the rows it checked.

export type StudentFacts = { id: number; branch_id: number; grade: number; status: string; archived_at: string | null; teacher_id: number | null }

export const quota = (sql: SqlStorage) => getSetting(sql, 'bimbel.teacherQuota')

/** Students that count against a teacher's quota: active and not archived, optionally leaving one out. */
export function load(sql: SqlStorage, teacherId: number, except?: number): number {
  return sql.exec<{ n: number }>("SELECT count(*) AS n FROM bimbel_students WHERE teacher_id = ? AND status = 'aktif' AND archived_at IS NULL AND id <> ?", teacherId, except ?? 0).one().n
}

export function teachesLevel(sql: SqlStorage, teacherId: number, level: Level): boolean {
  return sql.exec('SELECT 1 FROM bimbel_teacher_levels WHERE teacher_id = ? AND level = ?', teacherId, level).toArray().length > 0
}

export function teachesAt(sql: SqlStorage, teacherId: number, branchId: number): boolean {
  return sql.exec('SELECT 1 FROM bimbel_teacher_branches WHERE teacher_id = ? AND branch_id = ?', teacherId, branchId).toArray().length > 0
}

/** The Indonesian error for why `teacherId` cannot take the student, or null. The student is not counted twice. */
export function cannotTeach(sql: SqlStorage, teacherId: number, student: StudentFacts): BimbelError | null {
  const teacher = sql.exec<{ name: string; active: number }>('SELECT name, active FROM bimbel_teachers WHERE id = ?', teacherId).toArray()[0]
  if (!teacher || teacher.active !== 1) return conflict('Guru tidak aktif.')
  if (!teachesAt(sql, teacherId, student.branch_id)) return conflict(`Guru ${teacher.name} tidak mengajar di cabang ini.`)
  const level = levelOf(student.grade)
  if (!teachesLevel(sql, teacherId, level)) return conflict(`Guru ${teacher.name} tidak mengajar jenjang ${level}.`)
  const limit = quota(sql)
  if (load(sql, teacherId, student.id) >= limit) return conflict(`Kuota guru ${teacher.name} sudah penuh (${limit} siswa aktif).`)
  return null
}

/** Takes the teacher off a student and deletes the sessions they had together. */
export function unassign(sql: SqlStorage, studentId: number) {
  sql.exec('UPDATE bimbel_students SET teacher_id = NULL WHERE id = ?', studentId)
  sql.exec('DELETE FROM bimbel_sessions WHERE student_id = ?', studentId)
}

/**
 * After a change that may break the assignment (back to active, restored, a new grade): keeps the teacher when every
 * rule of 4.4 still holds, otherwise unassigns and returns the notice to show.
 */
export function recheckTeacher(sql: SqlStorage, student: StudentFacts): string | null {
  if (student.teacher_id === null) return null
  const problem = cannotTeach(sql, student.teacher_id, student)
  if (!problem) return null
  unassign(sql, student.id)
  return `${problem.error} Guru dilepas dari siswa ini.`
}
