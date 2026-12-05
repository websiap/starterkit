import { allow } from './access'
import { writeAudit } from './audit'
import {
  asRecord, conflict, invalid, isError, notFound, parseClass, parseMethod, parseYear,
  type AcademicYear, type PaymentMethod, type SchoolClass, type SchoolpayError,
} from './contract'

// Academic years, classes and payment methods (SPEC 3, 4). Bendahara writes; a kasir reads (filters, the cashier's method list).

type YearRow = { id: number; name: string; start_year: number; active: number; classes: number; students: number }
const YEARS = `SELECT y.id, y.name, y.start_year, y.active,
    (SELECT count(*) FROM schoolpay_classes c WHERE c.year_id = y.id) AS classes,
    (SELECT count(*) FROM schoolpay_enrollments e WHERE e.year_id = y.id) AS students
  FROM schoolpay_academic_years y`
const year = (row: YearRow): AcademicYear => ({ id: row.id, name: row.name, startYear: row.start_year, active: row.active === 1, classes: row.classes, students: row.students })
const findYear = (sql: SqlStorage, id: number) => sql.exec<YearRow>(`${YEARS} WHERE y.id = ?`, id).toArray()[0]

/** The active year's id, or null before the first year exists. */
export const activeYearId = (sql: SqlStorage): number | null =>
  sql.exec<{ id: number }>('SELECT id FROM schoolpay_academic_years WHERE active = 1').toArray()[0]?.id ?? null

export function listYears(sql: SqlStorage, userId: number): { items: AcademicYear[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  return { items: sql.exec<YearRow>(`${YEARS} ORDER BY y.start_year DESC`).toArray().map(year) }
}

/** `{ startYear }`. The first year becomes the active one. */
export function createYear(sql: SqlStorage, userId: number, value: unknown): AcademicYear | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseYear(value)
  if (isError(input)) return input
  if (sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE start_year = ?', input.startYear).toArray().length) return conflict(`Tahun ajaran ${input.name} sudah ada.`)
  const first = activeYearId(sql) === null
  const id = sql.exec<{ id: number }>('INSERT INTO schoolpay_academic_years (name, start_year, active) VALUES (?, ?, ?) RETURNING id', input.name, input.startYear, first ? 1 : 0).one().id
  return year(findYear(sql, id)!)
}

/** Makes `id` the active year (the default everywhere). */
export function activateYear(sql: SqlStorage, userId: number, id: number): AcademicYear | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findYear(sql, id)
  if (!row) return notFound('Tahun ajaran')
  if (row.active !== 1) {
    sql.exec('UPDATE schoolpay_academic_years SET active = 0 WHERE active = 1')
    sql.exec('UPDATE schoolpay_academic_years SET active = 1 WHERE id = ?', id)
    writeAudit(sql, actor, { action: 'Tahun ajaran aktif diganti', detail: { tahun: row.name } })
  }
  return year(findYear(sql, id)!)
}

/** Only a year with no classes and no payment types can be deleted; the active one only when it is the last. */
export function deleteYear(sql: SqlStorage, userId: number, id: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findYear(sql, id)
  if (!row) return notFound('Tahun ajaran')
  const types = sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_payment_types WHERE year_id = ?', id).one().n
  if (row.classes > 0 || types > 0) return conflict(`Tahun ajaran ${row.name} sudah punya kelas atau jenis pembayaran, jadi tidak bisa dihapus.`)
  const others = sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_academic_years WHERE id <> ?', id).one().n
  if (row.active === 1 && others > 0) return conflict('Aktifkan tahun ajaran lain dulu sebelum menghapus tahun yang aktif.')
  sql.exec('DELETE FROM schoolpay_academic_years WHERE id = ?', id)
  return { ok: true }
}

// ---------- Classes ----------

type ClassRow = { id: number; year_id: number; name: string; grade: number; students: number }
const CLASSES = `SELECT c.id, c.year_id, c.name, c.grade, (SELECT count(*) FROM schoolpay_enrollments e WHERE e.class_id = c.id) AS students FROM schoolpay_classes c`
const schoolClass = (row: ClassRow): SchoolClass => ({ id: row.id, yearId: row.year_id, name: row.name, grade: row.grade, students: row.students })
const findClass = (sql: SqlStorage, id: number) => sql.exec<ClassRow>(`${CLASSES} WHERE c.id = ?`, id).toArray()[0]
const nameTaken = (sql: SqlStorage, yearId: number, name: string, except = 0) =>
  sql.exec('SELECT 1 FROM schoolpay_classes WHERE year_id = ? AND name = ? COLLATE NOCASE AND id <> ?', yearId, name, except).toArray().length > 0

/** The classes of `yearId` (the active year when null), by grade then name. */
export function listClasses(sql: SqlStorage, userId: number, yearId: number | null): { yearId: number | null; items: SchoolClass[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const id = yearId ?? activeYearId(sql)
  if (id === null) return { yearId: null, items: [] }
  if (!findYear(sql, id)) return notFound('Tahun ajaran')
  return { yearId: id, items: sql.exec<ClassRow>(`${CLASSES} WHERE c.year_id = ? ORDER BY c.grade, c.name COLLATE NOCASE`, id).toArray().map(schoolClass) }
}

/** `{ yearId, name, grade }`. */
export function createClass(sql: SqlStorage, userId: number, yearId: number | null, value: unknown): SchoolClass | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  if (!findYear(sql, yearId)) return notFound('Tahun ajaran')
  const input = parseClass(value)
  if (isError(input)) return input
  if (nameTaken(sql, yearId, input.name)) return invalid(`Kelas ${input.name} sudah ada di tahun ajaran ini.`, { name: 'Nama kelas sudah dipakai.' })
  const id = sql.exec<{ id: number }>('INSERT INTO schoolpay_classes (year_id, name, grade) VALUES (?, ?, ?) RETURNING id', yearId, input.name, input.grade).one().id
  return schoolClass(findClass(sql, id)!)
}

export function updateClass(sql: SqlStorage, userId: number, id: number, value: unknown): SchoolClass | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findClass(sql, id)
  if (!row) return notFound('Kelas')
  const input = parseClass(value)
  if (isError(input)) return input
  if (nameTaken(sql, row.year_id, input.name, id)) return invalid(`Kelas ${input.name} sudah ada di tahun ajaran ini.`, { name: 'Nama kelas sudah dipakai.' })
  sql.exec('UPDATE schoolpay_classes SET name = ?, grade = ? WHERE id = ?', input.name, input.grade, id)
  return schoolClass(findClass(sql, id)!)
}

/**
 * `{ classes: [{ name, grade }] }`: several classes of `yearId` at once (the "Kelas baru" dialog). All or none: a bad row,
 * a name the year has, or a name twice in the list refuses the whole list, naming the row.
 */
export function createClasses(sql: SqlStorage, userId: number, yearId: number | null, value: unknown): { items: SchoolClass[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  if (!findYear(sql, yearId)) return notFound('Tahun ajaran')
  const list = asRecord(value)?.classes
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_CLASSES) return invalid(`Isi 1–${MAX_CLASSES} kelas.`)
  const inputs: { name: string; grade: number }[] = []
  const seen = new Set<string>()
  for (const [index, entry] of list.entries()) {
    const input = parseClass(entry)
    if (isError(input)) return invalid(`Baris ${index + 1}: ${input.error}`)
    const key = input.name.toLowerCase()
    if (seen.has(key)) return invalid(`Baris ${index + 1}: kelas ${input.name} tertulis dua kali.`)
    if (nameTaken(sql, yearId, input.name)) return invalid(`Baris ${index + 1}: kelas ${input.name} sudah ada di tahun ajaran ini.`)
    seen.add(key)
    inputs.push(input)
  }
  const ids = inputs.map(input => sql.exec<{ id: number }>('INSERT INTO schoolpay_classes (year_id, name, grade) VALUES (?, ?, ?) RETURNING id', yearId, input.name, input.grade).one().id)
  return { items: ids.map(id => schoolClass(findClass(sql, id)!)) }
}

const MAX_CLASSES = 50

/**
 * Copies the classes of the year before `yearId` into it, names and grades unchanged; a name the year has is skipped.
 * `classIds` (of the year before) copies only those; null copies all.
 */
export function copyClasses(sql: SqlStorage, userId: number, yearId: number | null, classIds: number[] | null = null): { copied: number; skipped: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  const year = findYear(sql, yearId)
  if (!year) return notFound('Tahun ajaran')
  const previous = sql.exec<{ id: number; name: string }>('SELECT id, name FROM schoolpay_academic_years WHERE start_year = ?', year.start_year - 1).toArray()[0]
  if (!previous) return conflict(`Tahun ajaran ${year.start_year - 1}/${year.start_year} belum ada, jadi tidak ada kelas yang bisa disalin.`)
  const all = sql.exec<{ id: number; name: string; grade: number }>('SELECT id, name, grade FROM schoolpay_classes WHERE year_id = ? ORDER BY grade, name COLLATE NOCASE', previous.id).toArray()
  if (all.length === 0) return conflict(`${previous.name} belum punya kelas.`)
  if (classIds !== null && classIds.length === 0) return invalid('Pilih minimal satu kelas.')
  if (classIds !== null && classIds.some(id => !all.some(row => row.id === id))) return invalid(`Ada kelas yang bukan kelas ${previous.name}.`)
  const rows = classIds === null ? all : all.filter(row => classIds.includes(row.id))
  let copied = 0
  for (const row of rows) {
    if (nameTaken(sql, yearId, row.name)) continue
    sql.exec('INSERT INTO schoolpay_classes (year_id, name, grade) VALUES (?, ?, ?)', yearId, row.name, row.grade)
    copied++
  }
  if (copied > 0) writeAudit(sql, actor, { action: 'Kelas disalin', detail: { dari: previous.name, ke: year.name, jumlah: copied } })
  return { copied, skipped: rows.length - copied }
}

/** Only an empty class (no student enrolled) can be deleted. */
export function deleteClass(sql: SqlStorage, userId: number, id: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findClass(sql, id)
  if (!row) return notFound('Kelas')
  if (row.students > 0) return conflict(`Kelas ${row.name} masih punya ${row.students} siswa, jadi tidak bisa dihapus.`)
  sql.exec('DELETE FROM schoolpay_classes WHERE id = ?', id)
  return { ok: true }
}

// ---------- Payment methods ----------

type MethodRow = { id: number; name: string; kind: PaymentMethod['kind']; active: number; sort: number }
const method = (row: MethodRow): PaymentMethod => ({ id: row.id, name: row.name, kind: row.kind, active: row.active === 1, sort: row.sort, system: row.kind === 'savings' || row.kind === 'offset' })
const findMethod = (sql: SqlStorage, id: number) => sql.exec<MethodRow>('SELECT id, name, kind, active, sort FROM schoolpay_methods WHERE id = ?', id).toArray()[0]
const methodTaken = (sql: SqlStorage, name: string, except = 0) =>
  sql.exec('SELECT 1 FROM schoolpay_methods WHERE name = ? COLLATE NOCASE AND id <> ?', name, except).toArray().length > 0

export function listMethods(sql: SqlStorage, userId: number): { items: PaymentMethod[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  return { items: sql.exec<MethodRow>('SELECT id, name, kind, active, sort FROM schoolpay_methods ORDER BY sort, name COLLATE NOCASE').toArray().map(method) }
}

/** `{ name, kind: 'cash' | 'transfer', sort? }`. The savings and offset methods are seeded, never created. */
export function createMethod(sql: SqlStorage, userId: number, value: unknown): PaymentMethod | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseMethod(value, true)
  if (isError(input)) return input
  if (methodTaken(sql, input.name)) return invalid(`Metode ${input.name} sudah ada.`, { name: 'Nama metode sudah dipakai.' })
  const id = sql.exec<{ id: number }>('INSERT INTO schoolpay_methods (name, kind, active, sort) VALUES (?, ?, ?, ?) RETURNING id', input.name, input.kind, input.active ? 1 : 0, input.sort).one().id
  writeAudit(sql, actor, { action: 'Metode pembayaran dibuat', detail: { metode: input.name } })
  return method(findMethod(sql, id)!)
}

/** `{ name, active, sort }`. A system method keeps its kind and stays active. */
export function updateMethod(sql: SqlStorage, userId: number, id: number, value: unknown): PaymentMethod | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findMethod(sql, id)
  if (!row) return notFound('Metode pembayaran')
  const input = parseMethod(value, false)
  if (isError(input)) return input
  if (methodTaken(sql, input.name, id)) return invalid(`Metode ${input.name} sudah ada.`, { name: 'Nama metode sudah dipakai.' })
  if (method(row).system && !input.active) return conflict(`Metode ${row.name} dipakai sistem dan tidak bisa dinonaktifkan.`)
  sql.exec('UPDATE schoolpay_methods SET name = ?, active = ?, sort = ? WHERE id = ?', input.name, input.active ? 1 : 0, input.sort, id)
  if (row.name !== input.name || (row.active === 1) !== input.active) {
    writeAudit(sql, actor, { action: 'Metode pembayaran diubah', detail: { metode: input.name, ...(row.name !== input.name ? { namaLama: row.name } : {}), aktif: input.active } })
  }
  return method(findMethod(sql, id)!)
}
