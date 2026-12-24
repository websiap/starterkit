import { actorOf, allow, reaches, scopeBranch, type Actor } from './access'
import { teachesAt } from './assignment'
import { writeAudit } from './audit'
import {
  asRecord, conflict, dateValue, forbidden, invalid, isError, LESSON_LABEL, lessonNote, notFound, parseId, parseLesson, TEACHER_DAYS,
  type BimbelError, type CardLesson, type Lesson, type LessonDay, type LessonProgram, type LessonRow, type LessonSaved, type LessonStatus, type LessonStudent, type LessonStrip,
} from './contract'
import { businessToday } from './defaults'
import { packsOf, recount } from './packages'
import { addDays, weekdayOf } from './time'
import { VISIT_SQL } from './visits'

// Who was at a lesson (SPEC 6.14): one record per enrollment, date and start time. The teachers' own attendance
// (attendance.ts, by QR) is something else. Nothing here holds an amount for a teacher. What a record does to the
// student's sessions is worked out by `recount` in packages.ts after every write.

// ---------- Reach ----------

/** Whose lessons a request is about: a teacher's own students, one branch, or all branches (both null). */
type Reach = { actor: Actor; teacherId: number | null; branchId: number | null }

function reachOf(sql: SqlStorage, userId: number, branchId: number | null): Reach | BimbelError {
  const actor = actorOf(sql, userId)
  if (actor.role === 'guru') return { actor, teacherId: actor.teacherId, branchId: null }
  const denied = allow(actor, 'pusat', 'cabang')
  if (denied) return denied
  const scope = scopeBranch(sql, actor, branchId, true)
  return isError(scope) ? scope : { actor, teacherId: null, branchId: scope.branch?.id ?? null }
}

/** Assigned to the teacher (first `?`), or taught by them in the schedule (second `?`). */
const OWN_STUDENTS = 'SELECT id FROM bimbel_students WHERE teacher_id = ? UNION SELECT student_id FROM bimbel_sessions WHERE teacher_id = ? AND student_id IS NOT NULL'

/** A condition on the branch column of a table with an index that starts with it, so all branches are still no scan. */
const inBranch = (column: string, branchId: number | null) => branchId === null ? { sql: `${column} IN (SELECT id FROM bimbel_branches)`, values: [] } : { sql: `${column} = ?`, values: [branchId] }

type Attendee = { id: number; name: string; branch_id: number; teacher_id: number | null; archived_at: string | null }

/** The student, when the actor may record their attendance. */
function attendee(sql: SqlStorage, actor: Actor, id: number): Attendee | null {
  const row = sql.exec<Attendee>('SELECT id, name, branch_id, teacher_id, archived_at FROM bimbel_students WHERE id = ?', id).toArray()[0]
  if (!row) return null
  if (actor.role !== 'guru') return reaches(actor, row.branch_id) ? row : null
  if (row.archived_at) return null
  const own = row.teacher_id === actor.teacherId || sql.exec('SELECT 1 FROM bimbel_sessions WHERE student_id = ? AND teacher_id = ? LIMIT 1', id, actor.teacherId).toArray().length > 0
  return own ? row : null
}

/** Checks a day to look at or to write: not ahead, and for a teacher not more than a week ago. */
function dayProblem(sql: SqlStorage, actor: Actor, date: string): BimbelError | null {
  const today = businessToday(sql)
  if (date > today) return problem('Kehadiran tidak bisa dicatat untuk tanggal yang akan datang.')
  if (actor.role === 'guru' && date < addDays(today, -TEACHER_DAYS)) return problem(`Guru hanya bisa mencatat sampai ${TEACHER_DAYS} hari ke belakang. Minta Admin Cabang.`)
  return null
}
const problem = (error: string) => invalid(error, { date: error })

// ---------- What a student can attend ----------

/** An enrollment runs on a day (`?` twice). One that ended without a day (from v0.2.1) does not. */
const RUNS_ON = "e.start_on <= ? AND (e.end_on >= ? OR (e.end_on IS NULL AND e.status = 'aktif'))"
/** It is on leave that day (`?` twice). */
const ON_LEAVE = 'EXISTS (SELECT 1 FROM bimbel_enrollment_pauses u WHERE u.enrollment_id = e.id AND u.from_on <= ? AND (u.to_on IS NULL OR u.to_on >= ?))'

type ProgramRow = { id: number; student_id: number; name: string; counts: number; away: number }

/** The programs of these students on a day, those that count sessions or visits first; and who is only on leave. */
function programsOn(sql: SqlStorage, actor: Actor, studentIds: number[], date: string): { of: (studentId: number) => LessonProgram[]; onLeave: (studentId: number) => boolean } {
  const rows = studentIds.length === 0 ? [] : sql.exec<ProgramRow>(`SELECT e.id, e.student_id, p.name, ${ON_LEAVE} AS away,
      EXISTS (SELECT 1 FROM bimbel_enrollment_fees f WHERE f.enrollment_id = e.id AND f.plan_type IN ('credit', 'usage')) AS counts
    FROM bimbel_enrollments e JOIN bimbel_programs p ON p.id = e.program_id
    WHERE e.student_id IN (SELECT value FROM json_each(?)) AND ${RUNS_ON} ORDER BY counts DESC, e.id`, date, date, JSON.stringify([...new Set(studentIds)]), date, date).toArray()
  const byStudent = Map.groupBy(rows, row => row.student_id)
  const packs = packsOf(sql, rows.filter(row => row.counts).map(row => row.id), actor.role === 'guru')
  return {
    of: id => (byStudent.get(id) ?? []).filter(row => !row.away).map(row => ({ enrollmentId: row.id, name: row.name, pack: packs.get(row.id) ?? null })),
    onLeave: id => (byStudent.get(id) ?? []).some(row => row.away),
  }
}

/** Where the student was at this hour the last time, looking back at most two months. */
function lastAt(sql: SqlStorage, programs: LessonProgram[], date: string, startMin: number): number | undefined {
  return programs.flatMap(({ enrollmentId }) => sql.exec<{ enrollment_id: number; date: string }>('SELECT enrollment_id, date FROM bimbel_student_attendance WHERE enrollment_id = ? AND date BETWEEN ? AND ? AND start_min = ? ORDER BY date DESC LIMIT 1',
    enrollmentId, addDays(date, -60), date, startMin).toArray()).sort((a, b) => b.date.localeCompare(a.date))[0]?.enrollment_id
}

// ---------- The day's list ----------

type SlotRow = { start_min: number; end_min: number; teacher_id: number; teacher_name: string; student_id: number | null; student_name: string | null }
type LessonRecord = {
  id: number; enrollment_id: number; program: string; student_id: number; student_name: string; start_min: number; end_min: number | null; status: LessonStatus
  teacher_id: number | null; teacher_name: string | null; note: string; lot_id: number | null; owed: number; billed_line_id: number | null; visit: number
}

/** Whether lesson `a` is a visit its enrollment pays for. */
const IS_VISIT = `EXISTS (SELECT 1 FROM bimbel_enrollment_fees f WHERE f.enrollment_id = a.enrollment_id AND f.plan_type = 'usage' AND ${VISIT_SQL})`

const lessonOf = (row: Pick<LessonRecord, 'id' | 'status' | 'note' | 'lot_id' | 'owed' | 'billed_line_id' | 'visit'>): Lesson => ({
  id: row.id, status: row.status, note: row.note, effect: row.billed_line_id !== null ? 'ditagih' : row.lot_id !== null ? 'paket' : row.owed ? 'hutang' : row.visit ? 'kunjungan' : null,
})

/**
 * The day's lessons in order of time: the slots of the weekly schedule, then what was recorded outside them. `studentId`
 * narrows it to one student. CROSS JOIN: the day comes first, never a list of all teachers or enrollments.
 */
function rowsOf(sql: SqlStorage, reach: Reach, date: string, studentId: number | null = null): LessonRow[] {
  const weekday = weekdayOf(date)
  const branch = inBranch('x.branch_id', reach.branchId)
  const slots = sql.exec<SlotRow>(`SELECT x.start_min, x.end_min, x.teacher_id, t.name AS teacher_name, x.student_id, s.name AS student_name
    FROM bimbel_sessions x CROSS JOIN bimbel_teachers t ON t.id = x.teacher_id LEFT JOIN bimbel_students s ON s.id = x.student_id
    WHERE x.weekday = ? AND s.archived_at IS NULL AND ${reach.teacherId !== null ? 'x.teacher_id = ?' : studentId === null ? branch.sql : '1 = 1'} ${studentId === null ? '' : 'AND x.student_id = ?'}`,
  weekday, ...(reach.teacherId !== null ? [reach.teacherId] : studentId === null ? branch.values : []), ...(studentId === null ? [] : [studentId])).toArray()

  const day = inBranch('a.branch_id', reach.branchId)
  const whose = studentId !== null ? { sql: 'a.enrollment_id IN (SELECT id FROM bimbel_enrollments WHERE student_id = ?)', values: [studentId] }
    : reach.teacherId !== null ? { sql: `a.enrollment_id IN (SELECT id FROM bimbel_enrollments WHERE student_id IN (${OWN_STUDENTS}))`, values: [reach.teacherId, reach.teacherId] } : day
  const records = sql.exec<LessonRecord>(`SELECT a.id, a.enrollment_id, p.name AS program, s.id AS student_id, s.name AS student_name, a.start_min, a.status, a.teacher_id, t.name AS teacher_name,
      a.note, a.lot_id, a.owed, a.billed_line_id, ${IS_VISIT} AS visit, (SELECT x.end_min FROM bimbel_sessions x WHERE x.student_id = s.id AND x.weekday = ? AND x.start_min = a.start_min) AS end_min
    FROM bimbel_student_attendance a CROSS JOIN bimbel_enrollments e ON e.id = a.enrollment_id JOIN bimbel_programs p ON p.id = e.program_id
      JOIN bimbel_students s ON s.id = e.student_id LEFT JOIN bimbel_teachers t ON t.id = a.teacher_id
    WHERE ${whose.sql} AND a.date = ? AND s.archived_at IS NULL`, weekday, ...whose.values, date).toArray()

  const programs = programsOn(sql, reach.actor, [...slots.flatMap(slot => slot.student_id ?? []), ...records.map(record => record.student_id)], date)
  const recorded = new Map(records.map(record => [`${record.student_id}|${record.start_min}`, record]))
  const row = (student: { id: number; name: string } | null, slot: Pick<LessonRow, 'startMin' | 'endMin' | 'teacherId' | 'teacherName'>, record?: LessonRecord): LessonRow => {
    const options = student ? programs.of(student.id) : []
    if (record && !options.some(option => option.enrollmentId === record.enrollment_id)) options.unshift({ enrollmentId: record.enrollment_id, name: record.program, pack: packsOf(sql, [record.enrollment_id], reach.actor.role === 'guru').get(record.enrollment_id) ?? null })
    return {
      ...slot, extra: slot.endMin === null, student, programs: options, lesson: record ? lessonOf(record) : null,
      enrollmentId: record?.enrollment_id ?? (options.length > 1 ? lastAt(sql, options, date, slot.startMin) : undefined) ?? options[0]?.enrollmentId ?? null,
      onLeave: student !== null && options.length === 0 && programs.onLeave(student.id),
    }
  }
  const rows = slots.map((slot) => {
    const key = `${slot.student_id}|${slot.start_min}`, record = recorded.get(key)
    recorded.delete(key)
    return row(slot.student_id === null ? null : { id: slot.student_id, name: slot.student_name! }, { startMin: slot.start_min, endMin: slot.end_min, teacherId: slot.teacher_id, teacherName: slot.teacher_name }, record)
  })
  for (const record of recorded.values()) rows.push(row({ id: record.student_id, name: record.student_name }, { startMin: record.start_min, endMin: record.end_min, teacherId: record.teacher_id, teacherName: record.teacher_name }, record))
  return rows.sort((a, b) => a.startMin - b.startMin || (a.student?.name ?? '').localeCompare(b.student?.name ?? ''))
}

/** All lessons of a student, newest first, with what pays for each: the list on `Kartu siswa`. Does not check who asks. */
export const lessonsOf = (sql: SqlStorage, studentId: number): CardLesson[] =>
  sql.exec<Pick<LessonRecord, 'id' | 'status' | 'note' | 'lot_id' | 'owed' | 'billed_line_id' | 'visit' | 'start_min' | 'program'> & { date: string; cover: string | null; invoice_id: number | null }>(`SELECT a.id, a.date, a.start_min, a.status, a.note, a.lot_id, a.owed, a.billed_line_id,
      ${IS_VISIT} AS visit, p.name AS program, c.description AS cover, b.invoice_id
    FROM bimbel_enrollments e JOIN bimbel_student_attendance a ON a.enrollment_id = e.id JOIN bimbel_programs p ON p.id = e.program_id LEFT JOIN bimbel_session_lots t ON t.id = a.lot_id
      LEFT JOIN bimbel_invoice_lines c ON c.id = t.line_id LEFT JOIN bimbel_invoice_lines b ON b.id = a.billed_line_id
    WHERE e.student_id = ? ORDER BY a.date DESC, a.start_min DESC, a.id DESC`, studentId).toArray()
    .map(row => ({ ...lessonOf(row), date: row.date, startMin: row.start_min, programName: row.program, cover: row.cover, invoiceId: row.invoice_id }))

export function lessonDay(sql: SqlStorage, userId: number, branchId: number | null, value: string | null): LessonDay | BimbelError {
  const reach = reachOf(sql, userId, branchId)
  if (isError(reach)) return reach
  const date = value === null ? businessToday(sql) : dateValue(value)
  if (!date) return problem('Tanggal tidak valid.')
  return dayProblem(sql, reach.actor, date) ?? { date, rows: rowsOf(sql, reach, date) }
}

/** Today and the days a teacher may still record: whether the schedule has a lesson, and whether a student of it is not recorded yet. */
export function lessonStrip(sql: SqlStorage, userId: number, branchId: number | null): LessonStrip | BimbelError {
  const reach = reachOf(sql, userId, branchId)
  if (isError(reach)) return reach
  const today = businessToday(sql)
  const mine = reach.teacherId !== null ? { sql: 'x.teacher_id = ?', values: [reach.teacherId] } : inBranch('x.branch_id', reach.branchId)
  const has = (where: string, ...values: SqlStorageValue[]) => sql.exec<{ yes: number }>(`SELECT EXISTS (SELECT 1 FROM bimbel_sessions x LEFT JOIN bimbel_students s ON s.id = x.student_id WHERE ${mine.sql} AND x.weekday = ? AND s.archived_at IS NULL ${where}) AS yes`,
    ...mine.values, ...values).one().yes === 1
  return {
    today,
    days: Array.from({ length: TEACHER_DAYS + 1 }, (_, back) => addDays(today, back - TEACHER_DAYS)).map((date) => {
      const lessons = has('', weekdayOf(date))
      return {
        date, lessons,
        waiting: lessons && has(`AND EXISTS (SELECT 1 FROM bimbel_enrollments e WHERE e.student_id = x.student_id AND ${RUNS_ON} AND NOT ${ON_LEAVE})
          AND NOT EXISTS (SELECT 1 FROM bimbel_enrollments e JOIN bimbel_student_attendance a ON a.enrollment_id = e.id AND a.date = ? AND a.start_min = x.start_min WHERE e.student_id = x.student_id)`,
        weekdayOf(date), date, date, date, date, date),
      }
    }),
  }
}

/** Students to pick for a lesson outside the schedule, with what they can attend that day; at most 20, by name. */
export function lessonStudents(sql: SqlStorage, userId: number, branchId: number | null, value: string | null, q: string): { items: LessonStudent[] } | BimbelError {
  const reach = reachOf(sql, userId, branchId)
  if (isError(reach)) return reach
  const date = dateValue(value)
  if (!date) return problem('Tanggal wajib diisi.')
  const late = dayProblem(sql, reach.actor, date)
  if (late) return late
  const branch = inBranch('branch_id', reach.branchId)
  const who = reach.teacherId !== null ? { sql: `id IN (${OWN_STUDENTS})`, values: [reach.teacherId, reach.teacherId] } : branch
  const rows = sql.exec<{ id: number; name: string; grade: number }>(`SELECT id, name, grade FROM bimbel_students WHERE ${who.sql} AND archived_at IS NULL AND instr(lower(name), lower(?)) > 0 ORDER BY name COLLATE NOCASE LIMIT 20`,
    ...who.values, q.trim().slice(0, 100)).toArray()
  const programs = programsOn(sql, reach.actor, rows.map(row => row.id), date)
  return { items: rows.map(row => ({ ...row, programs: programs.of(row.id) })) }
}

// ---------- Recording ----------

type Stored = { id: number; enrollment_id: number; date: string; start_min: number; status: LessonStatus; note: string; billed_line_id: number | null; student_id: number; branch_id: number }
const STORED = `SELECT a.id, a.enrollment_id, a.date, a.start_min, a.status, a.note, a.billed_line_id, e.student_id, a.branch_id
  FROM bimbel_student_attendance a JOIN bimbel_enrollments e ON e.id = a.enrollment_id`

/** What a write answers: the student's rows of that day as they are now. */
const answer = (sql: SqlStorage, actor: Actor, studentId: number, date: string): LessonSaved => ({ studentId, date, rows: rowsOf(sql, { actor, teacherId: actor.teacherId, branchId: actor.branchId }, date, studentId) })

/** What stands in the way of changing or deleting a record. */
function locked(sql: SqlStorage, actor: Actor, stored: Stored): BimbelError | null {
  if (stored.billed_line_id === null) return null
  if (actor.role === 'guru') return conflict('Kehadiran ini sudah ditagih. Hubungi Admin Cabang.')
  const { number } = sql.exec<{ number: string }>('SELECT x.number FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id WHERE l.id = ?', stored.billed_line_id).one()
  return conflict(`Kehadiran ini sudah ditagih di ${number}. Buat nota kredit untuk mengoreksinya.`)
}

/** What stands in the way of a record of this enrollment on that day and hour. */
function closed(sql: SqlStorage, enrollmentId: number, studentId: number, date: string, startMin: number, exceptId: number | null): BimbelError | null {
  const row = sql.exec<{ runs: number; away: number }>(`SELECT ${RUNS_ON} AS runs, ${ON_LEAVE} AS away FROM bimbel_enrollments e WHERE e.id = ?`, date, date, date, date, enrollmentId).one()
  if (!row.runs) return problem('Siswa tidak ikut program ini di tanggal itu.')
  if (row.away) return problem('Siswa sedang cuti di tanggal ini.')
  const twice = sql.exec(`SELECT 1 FROM bimbel_enrollments e JOIN bimbel_student_attendance a ON a.enrollment_id = e.id AND a.date = ? AND a.start_min = ? WHERE e.student_id = ? AND a.id IS NOT ?`, date, startMin, studentId, exceptId).toArray().length > 0
  return twice ? conflict('Kehadiran sesi ini sudah dicatat.') : null
}

/** The teacher of a new record: who records it, else who the schedule names, else the one picked, else the student's. */
function teacherFor(sql: SqlStorage, actor: Actor, student: Attendee, date: string, startMin: number, picked: number | null): number | null | BimbelError {
  if (actor.role === 'guru') return actor.teacherId
  if (picked !== null) return teachesAt(sql, picked, student.branch_id) ? picked : notFound('Guru')
  return sql.exec<{ teacher_id: number }>('SELECT teacher_id FROM bimbel_sessions WHERE student_id = ? AND weekday = ? AND start_min = ?', student.id, weekdayOf(date), startMin).toArray()[0]?.teacher_id ?? student.teacher_id
}

/** Changes and deletions by an admin are kept in the log; a teacher's are not. */
function log(sql: SqlStorage, actor: Actor, student: Attendee, stored: Stored, action: string, detail: Record<string, unknown>) {
  if (actor.role !== 'guru') writeAudit(sql, actor, { action, branchId: stored.branch_id, detail: { studentId: student.id, name: student.name, date: stored.date, ...detail } })
}

const enrollmentOf = (sql: SqlStorage, id: number) =>
  sql.exec<{ id: number; student_id: number; branch_id: number }>('SELECT id, student_id, branch_id FROM bimbel_enrollments WHERE id = ?', id).toArray()[0]

/**
 * One tap: `{ enrollmentId, date, startMin, status, note?, teacherId? }` writes the record, or changes the one that is
 * there, so a tap that is sent again changes nothing. With `fresh` (a lesson typed in) one that exists is refused.
 */
export function saveLesson(sql: SqlStorage, userId: number, value: unknown): LessonSaved | BimbelError {
  const actor = actorOf(sql, userId)
  if (actor.role === null) return forbidden
  const input = parseLesson(value)
  if (isError(input)) return input
  const enrollment = enrollmentOf(sql, input.enrollmentId)
  const student = enrollment && attendee(sql, actor, enrollment.student_id)
  if (!enrollment || !student) return notFound('Siswa')
  if (student.archived_at) return conflict('Siswa ini diarsipkan.')
  const { enrollmentId, date, startMin, status } = input
  const late = dayProblem(sql, actor, date)
  if (late) return late
  const stored = sql.exec<Stored>(`${STORED} WHERE a.enrollment_id = ? AND a.date = ? AND a.start_min = ?`, enrollmentId, date, startMin).toArray()[0]
  if (stored && !input.fresh) {
    if (stored.status === status && (input.note === null || input.note === stored.note)) return answer(sql, actor, student.id, date)
    const lock = locked(sql, actor, stored)
    if (lock) return lock
    sql.exec('UPDATE bimbel_student_attendance SET status = ?, note = coalesce(?, note), recorded_by = ? WHERE id = ?', status, input.note, userId, stored.id)
    if (stored.status !== status) {
      recount(sql, enrollmentId)
      log(sql, actor, student, stored, 'Kehadiran diubah', { from: LESSON_LABEL[stored.status], to: LESSON_LABEL[status] })
    }
    return answer(sql, actor, student.id, date)
  }
  const refused = closed(sql, enrollmentId, student.id, date, startMin, null)
  if (refused) return refused
  const teacherId = teacherFor(sql, actor, student, date, startMin, input.teacherId)
  if (isError(teacherId)) return teacherId
  sql.exec('INSERT INTO bimbel_student_attendance (branch_id, enrollment_id, date, start_min, status, teacher_id, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    enrollment.branch_id, enrollmentId, date, startMin, status, teacherId, input.note ?? '', userId)
  recount(sql, enrollmentId)
  return answer(sql, actor, student.id, date)
}

/** A record within the actor's reach that may still change. */
function changeable(sql: SqlStorage, userId: number, id: number): { actor: Actor; stored: Stored; student: Attendee } | BimbelError {
  const actor = actorOf(sql, userId)
  if (actor.role === null) return forbidden
  const stored = sql.exec<Stored>(`${STORED} WHERE a.id = ?`, id).toArray()[0]
  const student = stored && attendee(sql, actor, stored.student_id)
  if (!stored || !student) return notFound('Kehadiran')
  if (student.archived_at) return conflict('Siswa ini diarsipkan.')
  return dayProblem(sql, actor, stored.date) ?? locked(sql, actor, stored) ?? { actor, stored, student }
}

/** `{ note }`, or `{ enrollmentId }` to move the record to another program of the same student. */
export function changeLesson(sql: SqlStorage, userId: number, id: number, value: unknown): LessonSaved | BimbelError {
  const found = changeable(sql, userId, id)
  if (isError(found)) return found
  const { actor, stored, student } = found, body = asRecord(value)
  const note = body?.note === undefined ? stored.note : lessonNote(body.note)
  if (isError(note)) return note
  const enrollmentId = body?.enrollmentId === undefined ? stored.enrollment_id : parseId(body.enrollmentId)
  if (enrollmentId !== stored.enrollment_id) {
    const enrollment = enrollmentId === null ? undefined : enrollmentOf(sql, enrollmentId)
    if (!enrollment || enrollment.student_id !== student.id) return notFound('Program siswa')
    const refused = closed(sql, enrollment.id, student.id, stored.date, stored.start_min, stored.id)
    if (refused) return refused
    log(sql, actor, student, stored, 'Kehadiran diubah', { enrollmentId })
  }
  if (note !== stored.note) sql.exec('UPDATE bimbel_student_attendance SET note = ?, recorded_by = ? WHERE id = ?', note, userId, id)
  if (enrollmentId !== null && enrollmentId !== stored.enrollment_id) {
    // A session or a debt stays with the program it came from.
    sql.exec('UPDATE bimbel_student_attendance SET enrollment_id = ?, lot_id = NULL, owed = 0, recorded_by = ? WHERE id = ?', enrollmentId, userId, id)
    recount(sql, stored.enrollment_id)
    recount(sql, enrollmentId)
  }
  return answer(sql, actor, student.id, stored.date)
}

export function deleteLesson(sql: SqlStorage, userId: number, id: number): LessonSaved | BimbelError {
  const found = changeable(sql, userId, id)
  if (isError(found)) return found
  const { actor, stored, student } = found
  sql.exec('DELETE FROM bimbel_student_attendance WHERE id = ?', id)
  recount(sql, stored.enrollment_id)
  log(sql, actor, student, stored, 'Kehadiran dihapus', { status: LESSON_LABEL[stored.status] })
  return answer(sql, actor, student.id, stored.date)
}
