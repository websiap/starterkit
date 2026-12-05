import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { allow, type Actor } from './access'
import { writeAudit } from './audit'
import {
  asRecord, conflict, invalid, isError, notFound, parseId, parseStudent, STUDENT_STATUSES,
  type ImportIssue, type PromotionPreview, type PromotionResult, type SchoolpayError, type Student, type StudentInput, type StudentStatus,
  idList,
} from './contract'
import { MISSING_INVOICE, OVERPAID_LINE } from './invoices'
import { activeYearId } from './masters'

// Students and their classes per year (SPEC 4). Bendahara writes; a kasir reads the list. A student's class is an
// enrollment row for one academic year; the list shows the class of the year asked for, the active year by default.

type Row = {
  id: number; nis: string; name: string; gender: Student['gender']; guardian_name: string; guardian_phone: string
  status: StudentStatus; archived_at: string | null; class_id: number | null; class_name: string | null; grade: number | null; class_year: string | null
}

const COLUMNS = `s.id, s.nis, s.name, s.gender, s.guardian_name, s.guardian_phone, s.status, s.archived_at, c.id AS class_id, c.name AS class_name, c.grade, cy.name AS class_year`
/**
 * FROM with the student's class in one year. With `latest`, a student who has no class that year gets the class of
 * their latest year instead (a graduate's last class). `yearId` is always an integer id from the database or `parseId`,
 * so it is safe in the SQL text.
 */
const from = (yearId: number, latest = false) => `schoolpay_students s
  LEFT JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ${latest
    ? `coalesce((SELECT ${Math.trunc(yearId)} FROM schoolpay_enrollments WHERE student_id = s.id AND year_id = ${Math.trunc(yearId)}),
      (SELECT le.year_id FROM schoolpay_enrollments le JOIN schoolpay_academic_years ly ON ly.id = le.year_id WHERE le.student_id = s.id ORDER BY ly.start_year DESC LIMIT 1))`
    : Math.trunc(yearId)}
  LEFT JOIN schoolpay_classes c ON c.id = e.class_id
  LEFT JOIN schoolpay_academic_years cy ON cy.id = e.year_id`

const student = (row: Row): Student => ({
  id: row.id, nis: row.nis, name: row.name, gender: row.gender, guardianName: row.guardian_name, guardianPhone: row.guardian_phone,
  status: row.status, archived: row.archived_at !== null, classId: row.class_id, className: row.class_name, grade: row.grade, classYear: row.class_year,
})

const STUDENT_LIST: ListSpec = {
  search: "(s.name || ' ' || s.nis)",
  sort: { name: 's.name COLLATE NOCASE', nis: 's.nis', class: 'c.name COLLATE NOCASE', status: 's.status' },
  defaultSort: 'name',
  facets: { status: { column: 's.status', values: { aktif: 'aktif', lulus: 'lulus', keluar: 'keluar' } } },
  tieBreaker: 's.id',
}

const find = (sql: SqlStorage, id: number, yearId: number | null) =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM ${from(yearId ?? 0)} WHERE s.id = ?`, id).toArray()[0]
/** A student with the class of the active year, for other domains (invoices, cashier). */
export function studentById(sql: SqlStorage, id: number): Student | null {
  const row = find(sql, id, activeYearId(sql))
  return row ? student(row) : null
}
const nisTaken = (sql: SqlStorage, nis: string, except = 0) => sql.exec('SELECT 1 FROM schoolpay_students WHERE nis = ? AND id <> ?', nis, except).toArray().length > 0
const classOf = (sql: SqlStorage, id: number) => sql.exec<{ id: number; year_id: number; name: string }>('SELECT id, year_id, name FROM schoolpay_classes WHERE id = ?', id).toArray()[0]

/**
 * `search` is the query string: q (name or NIS), sort, page, size, status, plus tahun (a year id; the active year when
 * absent), kelas (a class id, or `none` for no class that year), arsip=1 for archived students, and tagihan=belum for
 * active students of a class that year who miss an invoice of an active type of that year (`MISSING_INVOICE`), or tagihan=lebih for students with an overpaid line in any year.
 * Without arsip, tagihan=lebih or semua=1 the list holds the year's students (and, from the active year on, active
 * students with no class yet); semua=1 searches every year.
 */
export function listStudents(sql: SqlStorage, userId: number, search: string): (ListPage<Student> & { yearId: number | null }) | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('tahun')
  const yearId = requested ? parseId(requested) : activeYearId(sql)
  if (requested && (yearId === null || !sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE id = ?', yearId).toArray().length)) return notFound('Tahun ajaran')
  const archive = params.get('arsip') === '1'
  const billing = params.get('tagihan')
  // Every year: the archive, overpayment (Beranda counts it over all students), and `semua=1` (search in all years;
  // a student without a class that year shows their latest class). Otherwise the year's students, and active students
  // still to be placed when the year is the active one or later.
  const everyYear = archive || billing === 'lebih' || params.get('semua') === '1'
  const where = [archive ? 's.archived_at IS NOT NULL' : 's.archived_at IS NULL']
  const values: SqlStorageValue[] = []
  if (!everyYear) {
    where.push(`(c.id IS NOT NULL OR (s.status = 'aktif'
      AND (SELECT start_year FROM schoolpay_academic_years WHERE id = ?) >= coalesce((SELECT start_year FROM schoolpay_academic_years WHERE active = 1), 0)))`)
    values.push(yearId ?? 0)
  }
  const kelas = params.get('kelas')
  if (kelas === 'none') where.push('c.id IS NULL')
  else if (kelas) {
    const classId = parseId(kelas)
    if (classId === null) return invalid('Kelas tidak valid.')
    where.push('c.id = ?'); values.push(classId)
  }
  if (billing === 'belum') where.push(`s.status = 'aktif' AND c.id IS NOT NULL AND ${MISSING_INVOICE}`)
  else if (billing === 'lebih') where.push(OVERPAID_LINE)
  const page = listPage<Row>(sql, from(yearId ?? 0, everyYear && !archive), COLUMNS, STUDENT_LIST, parseListQuery(params, STUDENT_LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(student), total: page.total, yearId }
}

/** Puts the student in `classId` for that class's year, or (null) takes them out of the active year's class. */
function enroll(sql: SqlStorage, studentId: number, classId: number | null): SchoolpayError | null {
  if (classId === null) {
    const year = activeYearId(sql)
    if (year !== null) sql.exec('DELETE FROM schoolpay_enrollments WHERE student_id = ? AND year_id = ?', studentId, year)
    return null
  }
  const target = classOf(sql, classId)
  if (!target) return invalid('Kelas tidak ditemukan.', { classId: 'Kelas tidak ditemukan.' })
  sql.exec(`INSERT INTO schoolpay_enrollments (student_id, year_id, class_id) VALUES (?, ?, ?)
    ON CONFLICT(student_id, year_id) DO UPDATE SET class_id = excluded.class_id`, studentId, target.year_id, classId)
  return null
}

/** The class a student input names must exist before anything is written. */
function checkInput(sql: SqlStorage, input: StudentInput, except = 0): SchoolpayError | null {
  if (nisTaken(sql, input.nis, except)) return invalid(`NIS ${input.nis} sudah dipakai siswa lain.`, { nis: 'NIS sudah dipakai.' })
  if (input.classId !== null && !classOf(sql, input.classId)) return invalid('Kelas tidak ditemukan.', { classId: 'Kelas tidak ditemukan.' })
  return null
}

const yearOfClass = (sql: SqlStorage, classId: number | null) => classId === null ? activeYearId(sql) : classOf(sql, classId)!.year_id

export function createStudent(sql: SqlStorage, userId: number, value: unknown): Student | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseStudent(value)
  if (isError(input)) return input
  const problem = checkInput(sql, input)
  if (problem) return problem
  const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_students (nis, name, gender, guardian_name, guardian_phone) VALUES (?, ?, ?, ?, ?) RETURNING id`,
    input.nis, input.name, input.gender, input.guardianName, input.guardianPhone).one().id
  enroll(sql, id, input.classId)
  return student(find(sql, id, yearOfClass(sql, input.classId))!)
}

/** Edits the fields; `classId` sets the class for that class's year, null removes the active year's class. */
export function updateStudent(sql: SqlStorage, userId: number, id: number, value: unknown): Student | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (!find(sql, id, null)) return notFound('Siswa')
  const input = parseStudent(value)
  if (isError(input)) return input
  const problem = checkInput(sql, input, id)
  if (problem) return problem
  sql.exec('UPDATE schoolpay_students SET nis = ?, name = ?, gender = ?, guardian_name = ?, guardian_phone = ? WHERE id = ?',
    input.nis, input.name, input.gender, input.guardianName, input.guardianPhone, id)
  enroll(sql, id, input.classId)
  return student(find(sql, id, yearOfClass(sql, input.classId))!)
}

const STATUS_ACTION: Record<StudentStatus, string> = { aktif: 'Siswa aktif kembali', lulus: 'Siswa lulus', keluar: 'Siswa keluar' }

export function setStatus(sql: SqlStorage, userId: number, id: number, value: unknown): Student | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = find(sql, id, activeYearId(sql))
  if (!row) return notFound('Siswa')
  const status = asRecord(value)?.status as StudentStatus
  if (!STUDENT_STATUSES.includes(status)) return invalid('Status tidak valid.')
  if (status !== row.status) {
    sql.exec('UPDATE schoolpay_students SET status = ? WHERE id = ?', status, id)
    writeAudit(sql, actor, { action: STATUS_ACTION[status], detail: { nis: row.nis, nama: row.name, dari: row.status } })
  }
  return student(find(sql, id, activeYearId(sql))!)
}

/** Archive (`archived: true`) or restore. An archived student leaves lists and new invoices; their records stay. */
export function setArchived(sql: SqlStorage, userId: number, id: number, value: unknown): Student | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = find(sql, id, activeYearId(sql))
  if (!row) return notFound('Siswa')
  const archived = asRecord(value)?.archived
  if (typeof archived !== 'boolean') return invalid('Isi permintaan tidak valid.')
  if (archived !== (row.archived_at !== null)) {
    sql.exec('UPDATE schoolpay_students SET archived_at = ? WHERE id = ?', archived ? new Date().toISOString() : null, id)
    writeAudit(sql, actor, { action: archived ? 'Siswa diarsipkan' : 'Siswa dipulihkan', detail: { nis: row.nis, nama: row.name } })
  }
  return student(find(sql, id, activeYearId(sql))!)
}

// ---------- Paste import ----------

type ImportRow = Omit<StudentInput, 'classId'> & { classId: number }

/** Checks pasted rows against the classes of `year` (the active year when null) and the NIS already in use (and repeated in the paste). */
function checkImport(sql: SqlStorage, records: unknown, year: number | null): { rows: ImportRow[] } | { issues: ImportIssue[] } | SchoolpayError {
  if (!Array.isArray(records) || records.length === 0) return invalid('Tidak ada baris untuk diimpor.')
  if (records.length > 1000) return invalid('Paling banyak 1000 baris sekali impor.')
  const yearId = year ?? activeYearId(sql)
  if (yearId === null) return conflict('Buat dan aktifkan tahun ajaran dulu.')
  const yearName = sql.exec<{ name: string }>('SELECT name FROM schoolpay_academic_years WHERE id = ?', yearId).toArray()[0]?.name
  if (!yearName) return notFound('Tahun ajaran')
  const classes = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM schoolpay_classes WHERE year_id = ?', yearId).toArray().map(row => [row.name.toLowerCase(), row.id]))
  const rows: ImportRow[] = []
  const issues: ImportIssue[] = []
  const seen = new Map<string, number>()
  records.forEach((record, row) => {
    const cells = asRecord(record) ?? {}
    const result = parseStudent({ ...cells, classId: null })
    const errors: Record<string, string> = isError(result) ? { ...result.errors ?? { name: result.error } } : {}
    const className = typeof cells.className === 'string' ? cells.className.trim() : ''
    const classId = classes.get(className.toLowerCase())
    if (!className) errors.className = 'Kelas wajib diisi.'
    else if (!classId) errors.className = `Kelas ${className} tidak ada di tahun ajaran ${yearName}.`
    if (!isError(result)) {
      if (seen.has(result.nis)) errors.nis = `NIS sama dengan baris ${seen.get(result.nis)! + 1}.`
      else if (nisTaken(sql, result.nis)) errors.nis = 'NIS sudah dipakai siswa lain.'
      seen.set(result.nis, seen.get(result.nis) ?? row)
    }
    if (Object.keys(errors).length) for (const [field, message] of Object.entries(errors)) issues.push({ row, field, message })
    else rows.push({ ...(result as StudentInput), classId: classId! })
  })
  return issues.length ? { issues } : { rows }
}

export function previewImport(sql: SqlStorage, userId: number, records: unknown, year: number | null = null): { issues: ImportIssue[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const checked = checkImport(sql, records, year)
  if (isError(checked)) return checked
  return { issues: 'issues' in checked ? checked.issues : [] }
}

/** Saves every row or none, each with its class in `year` (the active year when null). */
export function importStudents(sql: SqlStorage, userId: number, records: unknown, year: number | null = null): { created: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const checked = checkImport(sql, records, year)
  if (isError(checked)) return checked
  if ('issues' in checked) return invalid(`${checked.issues.length} sel perlu diperbaiki: ${checked.issues[0]!.message}`)
  for (const input of checked.rows) {
    const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_students (nis, name, gender, guardian_name, guardian_phone) VALUES (?, ?, ?, ?, ?) RETURNING id`,
      input.nis, input.name, input.gender, input.guardianName, input.guardianPhone).one().id
    enroll(sql, id, input.classId)
  }
  writeAudit(sql, actor, { action: 'Siswa diimpor', detail: { jumlah: checked.rows.length } })
  return { created: checked.rows.length }
}

// ---------- Year-end move ----------

type Source = { id: number; name: string; year_id: number; year_name: string; start_year: number }

function source(sql: SqlStorage, classId: number): Source | undefined {
  return sql.exec<Source>(`SELECT c.id, c.name, c.year_id, y.name AS year_name, y.start_year FROM schoolpay_classes c
    JOIN schoolpay_academic_years y ON y.id = c.year_id WHERE c.id = ?`, classId).toArray()[0]
}
const nextYear = (sql: SqlStorage, from: Source) =>
  sql.exec<{ id: number; name: string }>('SELECT id, name FROM schoolpay_academic_years WHERE start_year = ?', from.start_year + 1).toArray()[0] ?? null

type Movable = { id: number; nis: string; name: string; moved_to: string | null }
/** Active, unarchived students of the class, with the class they already have next year. */
function movable(sql: SqlStorage, from: Source, toYearId: number | null): Movable[] {
  return sql.exec<Movable>(`SELECT s.id, s.nis, s.name, nc.name AS moved_to FROM schoolpay_enrollments e
    JOIN schoolpay_students s ON s.id = e.student_id
    LEFT JOIN schoolpay_enrollments ne ON ne.student_id = s.id AND ne.year_id = ?
    LEFT JOIN schoolpay_classes nc ON nc.id = ne.class_id
    WHERE e.class_id = ? AND s.status = 'aktif' AND s.archived_at IS NULL ORDER BY s.name COLLATE NOCASE`, toYearId ?? 0, from.id).toArray()
}

/** The students of class `classId` who may move on, and the classes of the following year to move them to. */
export function promotionPreview(sql: SqlStorage, userId: number, classId: number): PromotionPreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const from = source(sql, classId)
  if (!from) return notFound('Kelas')
  const to = nextYear(sql, from)
  return {
    fromYear: from.year_name, toYear: to,
    students: movable(sql, from, to?.id ?? null).map(row => ({ id: row.id, nis: row.nis, name: row.name, movedTo: row.moved_to })),
    targets: to ? sql.exec<{ id: number; name: string; grade: number }>('SELECT id, name, grade FROM schoolpay_classes WHERE year_id = ? ORDER BY grade, name COLLATE NOCASE', to.id).toArray() : [],
  }
}

/**
 * `{ fromClassId, studentIds, toClassId }` puts the picked students in a class of the following year;
 * `{ fromClassId, studentIds, graduate: true }` marks them `lulus`. A picked student who no longer qualifies (left,
 * archived, another class, already placed next year) is skipped and named.
 */
export function promote(sql: SqlStorage, userId: number, value: unknown): PromotionResult | SchoolpayError {
  const actor: Actor | SchoolpayError = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = asRecord(value)
  const fromId = parseId(input?.fromClassId)
  const raw = input?.studentIds
  const ids = Array.isArray(raw) ? raw.map(parseId) : null
  if (fromId === null) return invalid('Pilih kelas asal.')
  if (!ids || ids.length === 0 || ids.length > 1000 || ids.includes(null)) return invalid('Pilih minimal satu siswa.')
  const from = source(sql, fromId)
  if (!from) return notFound('Kelas')
  const graduate = input?.graduate === true
  const to = nextYear(sql, from)
  let target: { id: number; year_id: number; name: string } | undefined
  if (!graduate) {
    const toId = parseId(input?.toClassId)
    if (toId === null) return invalid('Pilih kelas tujuan.')
    target = classOf(sql, toId)
    if (!target || !to || target.year_id !== to.id) return invalid(`Kelas tujuan harus kelas tahun ajaran ${to?.name ?? 'berikutnya'}.`)
  }
  const eligible = new Map(movable(sql, from, to?.id ?? null).map(row => [row.id, row]))
  const result: PromotionResult = { moved: 0, graduated: 0, skipped: [] }
  for (const id of new Set(ids as number[])) {
    const row = eligible.get(id)
    if (!row) {
      const known = sql.exec<{ name: string }>('SELECT name FROM schoolpay_students WHERE id = ?', id).toArray()[0]
      result.skipped.push({ name: known?.name ?? `Siswa #${id}`, message: `Bukan siswa aktif kelas ${from.name}.` })
    } else if (graduate) {
      sql.exec("UPDATE schoolpay_students SET status = 'lulus' WHERE id = ?", id)
      result.graduated++
    } else if (row.moved_to !== null) {
      result.skipped.push({ name: row.name, message: `Sudah di kelas ${row.moved_to} tahun ajaran ${to!.name}.` })
    } else {
      sql.exec('INSERT INTO schoolpay_enrollments (student_id, year_id, class_id) VALUES (?, ?, ?)', id, target!.year_id, target!.id)
      result.moved++
    }
  }
  if (result.moved + result.graduated > 0) {
    writeAudit(sql, actor, graduate
      ? { action: 'Siswa lulus', detail: { kelas: from.name, tahun: from.year_name, jumlah: result.graduated } }
      : { action: 'Pindah tahun ajaran', detail: { dari: `${from.name} ${from.year_name}`, ke: `${target!.name} ${to!.name}`, jumlah: result.moved } })
  }
  return result
}

type Destination = { toClassId: number } | { graduate: true }
type Move = { fromClassId: number; studentIds: number[] } & Destination

/** Where students of `from` go: `{ graduate: true }`, or `toClassId`, a class of the year after the class's year. */
function destination(sql: SqlStorage, from: Source, input: Record<string, unknown> | null): Destination | SchoolpayError {
  if (input?.graduate === true) return { graduate: true }
  const to = nextYear(sql, from)
  const toId = parseId(input?.toClassId)
  const target = toId === null ? undefined : classOf(sql, toId)
  if (!target || !to || target.year_id !== to.id) return invalid(`Kelas tujuan ${from.name} harus kelas tahun ajaran ${to?.name ?? 'berikutnya'}.`)
  return { toClassId: target.id }
}

/**
 * `{ moves: [{ fromClassId, toClassId | graduate: true, exceptStudentIds? }], students: [{ studentId, fromClassId, toClassId | graduate: true }] }`:
 * every active student of each class in `moves` who has no class next year yet moves to the target (a class of the
 * year after the class's year) or graduates, except those in `exceptStudentIds` and those in `students`, who go where
 * their own entry says. All moves are checked before any is written.
 */
export function promoteClasses(sql: SqlStorage, userId: number, value: unknown): PromotionResult | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const body = asRecord(value)
  const rawMoves = body?.moves ?? []
  const rawStudents = body?.students ?? []
  if (!Array.isArray(rawMoves) || !Array.isArray(rawStudents) || rawMoves.length > 200 || rawStudents.length > 1000 || rawMoves.length + rawStudents.length === 0) {
    return invalid('Pilih minimal satu kelas atau siswa untuk dipindahkan.')
  }
  // One by one: grouped per class and destination, so each group is one move (and one audit entry).
  const single = new Map<string, Move>()
  const singleIds = new Set<number>()
  for (const item of rawStudents) {
    const input = asRecord(item)
    const studentId = parseId(input?.studentId)
    const fromId = parseId(input?.fromClassId)
    const from = fromId === null ? undefined : source(sql, fromId)
    if (studentId === null || !from) return invalid('Siswa atau kelas asal tidak ditemukan.')
    if (singleIds.has(studentId)) return invalid('Ada siswa yang dipilih dua kali.')
    const where = destination(sql, from, input)
    if (isError(where)) return where
    singleIds.add(studentId)
    const key = `${from.id}:${'graduate' in where ? 'lulus' : where.toClassId}`
    const group = single.get(key)
    if (group) group.studentIds.push(studentId)
    else single.set(key, { fromClassId: from.id, studentIds: [studentId], ...where })
  }
  const moves: Move[] = []
  for (const item of rawMoves) {
    const input = asRecord(item)
    const fromId = parseId(input?.fromClassId)
    const from = fromId === null ? undefined : source(sql, fromId)
    if (!from) return invalid('Kelas asal tidak ditemukan.')
    if (moves.some(move => move.fromClassId === from.id)) return invalid(`Kelas ${from.name} dipilih dua kali.`)
    const except = idList(input?.exceptStudentIds, 1000)
    if (!except) return invalid(`Pengecualian kelas ${from.name} tidak valid.`)
    const where = destination(sql, from, input)
    if (isError(where)) return where
    const studentIds = movable(sql, from, nextYear(sql, from)?.id ?? null)
      .filter(row => row.moved_to === null && !except.includes(row.id) && !singleIds.has(row.id)).map(row => row.id)
    moves.push({ fromClassId: from.id, studentIds, ...where })
  }
  const total: PromotionResult = { moved: 0, graduated: 0, skipped: [] }
  for (const move of [...moves, ...single.values()]) {
    if (move.studentIds.length === 0) continue
    const result = promote(sql, userId, move)
    if (isError(result)) return result
    total.moved += result.moved
    total.graduated += result.graduated
    total.skipped.push(...result.skipped)
  }
  return total
}
