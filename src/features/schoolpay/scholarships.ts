import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { allow, type Actor } from './access'
import { writeAudit } from './audit'
import {
  amountValue, asRecord, conflict, invalid, isError, monthLabel, MONTH_NAMES, notFound, parseCategory, parseId, parseScholarship, rupiah, scholarshipCovers, schoolOrder,
  type ImportIssue, type RetariffLine, type Scholarship, type ScholarshipCategory, type ScholarshipCopyItem, type ScholarshipCopyPreview, type ScholarshipInput, type ScholarshipPreview, type ScholarshipRecapRow, type SchoolpayError,
} from './contract'
import { activeYearId } from './masters'

// Scholarships (SPEC 7): a reduced tariff for one student and one type (so one year): on a monthly type for a range of
// months in school order, on a one-time type for its single line (no months). Creating, changing or removing one sets the tariff of the lines in range in the same write; months
// paid above the new tariff become overpaid (SPEC 6.4). Bendahara only.

/** A month's place in school order inside SQL (July = 0 … June = 11), as `schoolOrder`. */
const ORDER = (column: string) => `((${column} + 5) % 12)`

// ---------- Categories ----------

export function listCategories(sql: SqlStorage, userId: number): { items: ScholarshipCategory[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  return {
    items: sql.exec<{ id: number; name: string; active: number; sort: number; used: number }>(`SELECT c.id, c.name, c.active, c.sort,
      (SELECT count(*) FROM schoolpay_scholarships s WHERE s.category_id = c.id) AS used FROM schoolpay_scholarship_categories c ORDER BY c.sort, c.name COLLATE NOCASE`)
      .toArray().map(row => ({ id: row.id, name: row.name, active: row.active === 1, sort: row.sort, used: row.used })),
  }
}

const categoryTaken = (sql: SqlStorage, name: string, except = 0) =>
  sql.exec('SELECT 1 FROM schoolpay_scholarship_categories WHERE name = ? COLLATE NOCASE AND id <> ?', name, except).toArray().length > 0

export function createCategory(sql: SqlStorage, userId: number, value: unknown): ScholarshipCategory | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseCategory(value)
  if (isError(input)) return input
  if (categoryTaken(sql, input.name)) return invalid('Nama kategori sudah dipakai.', { name: 'Nama kategori sudah dipakai.' })
  const id = sql.exec<{ id: number }>('INSERT INTO schoolpay_scholarship_categories (name, active, sort) VALUES (?, ?, ?) RETURNING id', input.name, input.active ? 1 : 0, input.sort).one().id
  return { id, ...input, used: 0 }
}

export function updateCategory(sql: SqlStorage, userId: number, id: number, value: unknown): ScholarshipCategory | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseCategory(value)
  if (isError(input)) return input
  if (!sql.exec('SELECT 1 FROM schoolpay_scholarship_categories WHERE id = ?', id).toArray().length) return notFound('Kategori')
  if (categoryTaken(sql, input.name, id)) return invalid('Nama kategori sudah dipakai.', { name: 'Nama kategori sudah dipakai.' })
  sql.exec('UPDATE schoolpay_scholarship_categories SET name = ?, active = ?, sort = ? WHERE id = ?', input.name, input.active ? 1 : 0, input.sort, id)
  const used = sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_scholarships WHERE category_id = ?', id).one().n
  return { id, ...input, used }
}

/** Only a category no scholarship uses; otherwise mark it inactive. */
export function deleteCategory(sql: SqlStorage, userId: number, id: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (sql.exec('SELECT 1 FROM schoolpay_scholarships WHERE category_id = ? LIMIT 1', id).toArray().length) return conflict('Kategori ini sudah dipakai beasiswa; nonaktifkan saja.')
  const deleted = sql.exec('DELETE FROM schoolpay_scholarship_categories WHERE id = ? RETURNING id', id).toArray().length
  return deleted ? { ok: true } : notFound('Kategori')
}

// ---------- Retariffing ----------

/** Months in school order; both null on a one-time type (the scholarship covers its single line). */
type Months = { start_month: number | null; end_month: number | null }
type Range = Months & { reduced_tariff: number }
const inRange = (range: Months, month: number | null) => scholarshipCovers({ startMonth: range.start_month, endMonth: range.end_month }, month)
/** Two scholarships of one student and type; a one-time type has one line, so any two of it overlap. */
const overlaps = (a: Months, b: Months) => a.start_month === null || a.end_month === null || b.start_month === null || b.end_month === null
  || (schoolOrder(a.start_month) <= schoolOrder(b.end_month) && schoolOrder(b.start_month) <= schoolOrder(a.end_month))
/** `Juli–Desember`, or `Sekali bayar` without months. */
const monthsText = (range: Months) => range.start_month === null || range.end_month === null ? 'Sekali bayar' : `${MONTH_NAMES[range.start_month]}–${MONTH_NAMES[range.end_month]}`

type Change = { lineId: number; month: number | null; from: number; to: number; paid: number; startYear: number }

/**
 * The tariffs a student's invoice of a type gets when its scholarships become `after`: every month that `touched`
 * covers takes the reduced tariff of the scholarship that covers it, or its base tariff. Lines elsewhere keep theirs.
 */
function plan(sql: SqlStorage, studentId: number, typeId: number, touched: Months[], after: Range[]): Change[] {
  const lines = sql.exec<{ id: number; month: number | null; base_tariff: number; tariff: number; paid: number; start_year: number }>(`SELECT l.id, l.month, l.base_tariff, l.tariff, l.paid, y.start_year
    FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_payment_types t ON t.id = i.type_id
    JOIN schoolpay_academic_years y ON y.id = t.year_id
    WHERE i.student_id = ? AND i.type_id = ? AND i.cancelled_at IS NULL ORDER BY ${ORDER('l.month')}`, studentId, typeId).toArray()
  const changes: Change[] = []
  for (const line of lines) {
    if (!touched.some(range => inRange(range, line.month))) continue
    const to = after.find(range => inRange(range, line.month))?.reduced_tariff ?? line.base_tariff
    if (to !== line.tariff) changes.push({ lineId: line.id, month: line.month, from: line.tariff, to, paid: line.paid, startYear: line.start_year })
  }
  return changes
}

/** What a save shows first: each line's tariff before and after, and the overpaid it adds (paid above the new tariff). */
const previewOf = (changes: Change[]): ScholarshipPreview => {
  const lines: RetariffLine[] = changes.map(change => ({
    label: monthLabel(change.month, change.startYear), from: change.from, to: change.to, paid: change.paid,
    overpaid: Math.max(0, change.paid - change.to) - Math.max(0, change.paid - change.from),
  }))
  return { lines, overpaid: lines.reduce((sum, line) => sum + Math.max(0, line.overpaid), 0) }
}

const apply = (sql: SqlStorage, changes: Change[]) => { for (const change of changes) sql.exec('UPDATE schoolpay_invoice_lines SET tariff = ? WHERE id = ?', change.to, change.lineId) }

type Row = Range & { id: number; student_id: number; type_id: number; category_id: number; basis: string; note: string }
const findRow = (sql: SqlStorage, id: number) => sql.exec<Row>('SELECT id, student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note FROM schoolpay_scholarships WHERE id = ?', id).toArray()[0]
const othersOf = (sql: SqlStorage, studentId: number, typeId: number, except: number) =>
  sql.exec<Row>('SELECT id, student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note FROM schoolpay_scholarships WHERE student_id = ? AND type_id = ? AND id <> ?', studentId, typeId, except).toArray()

/**
 * The input as its type takes it: a monthly type needs months; a one-time type has none (any given are dropped, so a
 * pasted row may carry them).
 */
function fitType(input: ScholarshipInput, kind: string): ScholarshipInput | SchoolpayError {
  if (kind !== 'monthly') return { ...input, startMonth: null, endMonth: null }
  if (input.startMonth === null) return invalid('Isi bulan mulai dan bulan akhir untuk jenis bulanan.', { startMonth: 'Isi bulan mulai.', endMonth: 'Isi bulan akhir.' })
  return input
}

/**
 * The checks of a new or changed scholarship against the current rows; `current` is the row being changed. Returns
 * the input fitted to its type (`fitType`), which is what is saved.
 */
function check(sql: SqlStorage, value: ScholarshipInput, current: Row | null): { input: ScholarshipInput; studentName: string; typeName: string } | SchoolpayError {
  const student = sql.exec<{ name: string; nis: string }>('SELECT name, nis FROM schoolpay_students WHERE id = ?', value.studentId).toArray()[0]
  if (!student) return notFound('Siswa')
  const type = sql.exec<{ name: string; kind: string; year: string }>('SELECT t.name, t.kind, y.name AS year FROM schoolpay_payment_types t JOIN schoolpay_academic_years y ON y.id = t.year_id WHERE t.id = ?', value.typeId).toArray()[0]
  if (!type) return notFound('Jenis pembayaran')
  const input = fitType(value, type.kind)
  if (isError(input)) return input
  const category = sql.exec<{ active: number }>('SELECT active FROM schoolpay_scholarship_categories WHERE id = ?', input.categoryId).toArray()[0]
  if (!category) return notFound('Kategori')
  if (category.active !== 1 && current?.category_id !== input.categoryId) return invalid('Kategori ini tidak aktif.', { categoryId: 'Kategori ini tidak aktif.' })
  const range = { start_month: input.startMonth, end_month: input.endMonth }
  const clash = othersOf(sql, input.studentId, input.typeId, current?.id ?? 0).find(other => overlaps(other, range))
  if (clash && input.startMonth === null) return conflict(`${student.name} sudah punya beasiswa untuk ${type.name}; ubah yang itu.`)
  if (clash) return conflict(`Bulan ${monthsText(range)} bertumpang tindih dengan beasiswa ${monthsText(clash)} ${student.name} untuk ${type.name}.`)
  return { input, studentName: `${student.name} (${student.nis})`, typeName: `${type.name} ${type.year}` }
}

/** The changes a save would make: `input` null removes the scholarship `id`; `id` null adds one. */
function changesFor(sql: SqlStorage, input: ScholarshipInput | null, current: Row | null): Change[] {
  const studentId = input?.studentId ?? current!.student_id
  const typeId = input?.typeId ?? current!.type_id
  const others = othersOf(sql, studentId, typeId, current?.id ?? 0)
  const next: Range | null = input ? { start_month: input.startMonth, end_month: input.endMonth, reduced_tariff: input.reducedTariff } : null
  const touched = [...(next ? [next] : []), ...(current && current.student_id === studentId && current.type_id === typeId ? [current] : [])]
  const changes = plan(sql, studentId, typeId, touched, [...others, ...(next ? [next] : [])])
  // Moved to another student or type: the old lines go back as well.
  if (current && (current.student_id !== studentId || current.type_id !== typeId)) {
    changes.push(...plan(sql, current.student_id, current.type_id, [current], othersOf(sql, current.student_id, current.type_id, current.id)))
  }
  return changes
}

// ---------- Scholarships ----------

type ListRow = Row & { student_name: string; nis: string; class_name: string | null; type_name: string; year_id: number; year_name: string; start_year: number; category_name: string }

const SELECT = `s.id, s.student_id, s.type_id, s.category_id, s.start_month, s.end_month, s.reduced_tariff, s.basis, s.note,
  st.name AS student_name, st.nis, c.name AS class_name, t.name AS type_name, t.year_id, y.name AS year_name, y.start_year, k.name AS category_name`
const FROM = `schoolpay_scholarships s JOIN schoolpay_students st ON st.id = s.student_id JOIN schoolpay_payment_types t ON t.id = s.type_id
  JOIN schoolpay_academic_years y ON y.id = t.year_id JOIN schoolpay_scholarship_categories k ON k.id = s.category_id
  LEFT JOIN schoolpay_enrollments e ON e.student_id = s.student_id AND e.year_id = t.year_id LEFT JOIN schoolpay_classes c ON c.id = e.class_id`

const toScholarship = (row: ListRow): Scholarship => ({
  id: row.id, studentId: row.student_id, studentName: row.student_name, nis: row.nis, className: row.class_name, typeId: row.type_id, typeName: row.type_name,
  yearId: row.year_id, yearName: row.year_name, categoryId: row.category_id, categoryName: row.category_name, startMonth: row.start_month, endMonth: row.end_month,
  period: row.start_month === null || row.end_month === null ? 'Sekali bayar' : `${monthLabel(row.start_month, row.start_year)} – ${monthLabel(row.end_month, row.start_year)}`, reducedTariff: row.reduced_tariff, basis: row.basis, note: row.note,
})

const byId = (sql: SqlStorage, id: number) => {
  const row = sql.exec<ListRow>(`SELECT ${SELECT} FROM ${FROM} WHERE s.id = ?`, id).toArray()[0]
  return row ? toScholarship(row) : null
}

const LIST: ListSpec = {
  search: "(st.name || ' ' || st.nis)",
  sort: { student: 'st.name COLLATE NOCASE', type: 't.name COLLATE NOCASE', reduced: 's.reduced_tariff' },
  defaultSort: 'student',
  facets: {},
  tieBreaker: 's.id',
}

/** Scholarships of a year (`tahun`, the active year by default), filtered by `kategori` and `siswa`. */
export function listScholarships(sql: SqlStorage, userId: number, search: string): (ListPage<Scholarship> & { yearId: number | null }) | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const yearId = params.get('tahun') ? parseId(params.get('tahun')) : activeYearId(sql)
  const where = ['t.year_id = ?']
  const values: SqlStorageValue[] = [yearId ?? 0]
  const category = parseId(params.get('kategori')); if (category) { where.push('s.category_id = ?'); values.push(category) }
  const student = parseId(params.get('siswa')); if (student) { where.push('s.student_id = ?'); values.push(student) }
  const page = listPage<ListRow>(sql, FROM, SELECT, LIST, parseListQuery(params, LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(toScholarship), total: page.total, yearId }
}

export function getScholarship(sql: SqlStorage, userId: number, id: number): Scholarship | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  return byId(sql, id) ?? notFound('Beasiswa')
}

/** `{ ...input, id? }` or `{ id, remove: true }`: the lines the save would retariff, and the overpaid it would make. */
export function previewScholarship(sql: SqlStorage, userId: number, value: unknown): ScholarshipPreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const record = asRecord(value) ?? {}
  const id = record.id === undefined || record.id === null ? null : parseId(record.id)
  const current = id === null ? null : findRow(sql, id) ?? null
  if (id !== null && !current) return notFound('Beasiswa')
  if (record.remove === true) return previewOf(changesFor(sql, null, current))
  const input = parseScholarship(value)
  if (isError(input)) return input
  const checked = check(sql, input, current)
  if (isError(checked)) return checked
  return previewOf(changesFor(sql, checked.input, current))
}

function save(sql: SqlStorage, actor: Actor, value: ScholarshipInput, current: Row | null): Scholarship | SchoolpayError {
  const checked = check(sql, value, current)
  if (isError(checked)) return checked
  const { input } = checked
  const changes = changesFor(sql, input, current)
  let id = current?.id ?? 0
  if (current) {
    sql.exec('UPDATE schoolpay_scholarships SET student_id = ?, type_id = ?, category_id = ?, start_month = ?, end_month = ?, reduced_tariff = ?, basis = ?, note = ? WHERE id = ?',
      input.studentId, input.typeId, input.categoryId, input.startMonth, input.endMonth, input.reducedTariff, input.basis, input.note, current.id)
  } else {
    id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_scholarships (student_id, type_id, category_id, start_month, end_month, reduced_tariff, basis, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, input.studentId, input.typeId, input.categoryId, input.startMonth, input.endMonth, input.reducedTariff, input.basis, input.note).one().id
  }
  apply(sql, changes)
  const preview = previewOf(changes)
  writeAudit(sql, actor, {
    action: current ? 'Beasiswa diubah' : 'Beasiswa dibuat',
    detail: { siswa: checked.studentName, jenis: checked.typeName, bulan: monthsText({ start_month: input.startMonth, end_month: input.endMonth }), tarif: input.reducedTariff, baris: changes.length, ...(preview.overpaid ? { lebihBayar: preview.overpaid } : {}) },
  })
  return byId(sql, id)!
}

export function createScholarship(sql: SqlStorage, userId: number, value: unknown): Scholarship | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseScholarship(value)
  if (isError(input)) return input
  return save(sql, actor, input, null)
}

export function updateScholarship(sql: SqlStorage, userId: number, id: number, value: unknown): Scholarship | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const current = findRow(sql, id)
  if (!current) return notFound('Beasiswa')
  const input = parseScholarship(value)
  if (isError(input)) return input
  return save(sql, actor, input, current)
}

/** Removes a scholarship; its months go back to the base tariff. */
export function deleteScholarship(sql: SqlStorage, userId: number, id: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const current = findRow(sql, id)
  if (!current) return notFound('Beasiswa')
  const before = byId(sql, id)!
  const changes = changesFor(sql, null, current)
  sql.exec('DELETE FROM schoolpay_scholarships WHERE id = ?', id)
  apply(sql, changes)
  writeAudit(sql, actor, { action: 'Beasiswa dihapus', detail: { siswa: `${before.studentName} (${before.nis})`, jenis: `${before.typeName} ${before.yearName}`, bulan: before.period, baris: changes.length } })
  return { ok: true }
}

/** Per category for a year: scholarships, students, and the total reduction on invoices not cancelled. */
export function scholarshipRecap(sql: SqlStorage, userId: number, yearId: number | null): { yearId: number | null; items: ScholarshipRecapRow[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const year = yearId ?? activeYearId(sql)
  const items = sql.exec<{ id: number; name: string; scholarships: number; students: number; reduction: number }>(`SELECT k.id, k.name,
      (SELECT count(*) FROM schoolpay_scholarships s JOIN schoolpay_payment_types t ON t.id = s.type_id WHERE s.category_id = k.id AND t.year_id = ?1) AS scholarships,
      (SELECT count(DISTINCT s.student_id) FROM schoolpay_scholarships s JOIN schoolpay_payment_types t ON t.id = s.type_id WHERE s.category_id = k.id AND t.year_id = ?1) AS students,
      (SELECT coalesce(sum(l.base_tariff - l.tariff), 0) FROM schoolpay_scholarships s JOIN schoolpay_payment_types t ON t.id = s.type_id
        JOIN schoolpay_invoices i ON i.student_id = s.student_id AND i.type_id = s.type_id AND i.cancelled_at IS NULL
        JOIN schoolpay_invoice_lines l ON l.invoice_id = i.id
          AND (s.start_month IS NULL OR (l.month IS NOT NULL AND ${ORDER('l.month')} BETWEEN ${ORDER('s.start_month')} AND ${ORDER('s.end_month')}))
        WHERE s.category_id = k.id AND t.year_id = ?1) AS reduction
    FROM schoolpay_scholarship_categories k ORDER BY k.sort, k.name COLLATE NOCASE`, year ?? 0).toArray()
  return { yearId: year, items: items.filter(row => row.scholarships > 0).map(row => ({ categoryId: row.id, categoryName: row.name, scholarships: row.scholarships, students: row.students, reduction: row.reduction })) }
}

// ---------- Paste import ----------

/**
 * Rows of `{ nis, typeName, categoryName, startMonth?, endMonth?, reducedTariff, basis?, note? }` against the active
 * year. Months are needed for a monthly type and ignored for a one-time type.
 */
function checkImport(sql: SqlStorage, records: unknown): { rows: ScholarshipInput[] } | { issues: ImportIssue[] } | SchoolpayError {
  if (!Array.isArray(records) || records.length === 0) return invalid('Tidak ada baris untuk diimpor.')
  if (records.length > 1000) return invalid('Paling banyak 1000 baris sekali impor.')
  const yearId = activeYearId(sql)
  if (yearId === null) return conflict('Buat dan aktifkan tahun ajaran dulu.')
  const types = new Map(sql.exec<{ id: number; name: string; kind: string }>('SELECT id, name, kind FROM schoolpay_payment_types WHERE year_id = ?', yearId).toArray().map(row => [row.name.toLowerCase(), row]))
  const categories = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM schoolpay_scholarship_categories WHERE active = 1').toArray().map(row => [row.name.toLowerCase(), row.id]))
  const rows: ScholarshipInput[] = []
  const issues: ImportIssue[] = []
  records.forEach((record, row) => {
    const cells = asRecord(record) ?? {}
    const cell = (key: string) => typeof cells[key] === 'string' ? (cells[key] as string).trim() : ''
    const errors: Record<string, string> = {}
    const studentId = sql.exec<{ id: number }>('SELECT id FROM schoolpay_students WHERE nis = ?', cell('nis')).toArray()[0]?.id ?? null
    if (!cell('nis')) errors.nis = 'NIS wajib diisi.'
    else if (studentId === null) errors.nis = `Tidak ada siswa dengan NIS ${cell('nis')}.`
    const type = types.get(cell('typeName').toLowerCase()) ?? null
    const typeId = type?.id ?? null
    if (typeId === null) errors.typeName = `Jenis "${cell('typeName')}" tidak ada di tahun ajaran aktif.`
    const categoryId = categories.get(cell('categoryName').toLowerCase()) ?? null
    if (categoryId === null) errors.categoryName = `Kategori "${cell('categoryName')}" tidak ada atau tidak aktif.`
    const reduced = cell('reducedTariff').replace(/[^\d]/g, '')
    const raw = parseScholarship({ studentId: studentId ?? 1, typeId: typeId ?? 1, categoryId: categoryId ?? 1, startMonth: cell('startMonth'), endMonth: cell('endMonth'), reducedTariff: reduced === '' ? null : Number(reduced), basis: cell('basis'), note: cell('note') })
    const parsed = isError(raw) || !type ? raw : fitType(raw, type.kind)
    if (isError(parsed)) for (const [field, message] of Object.entries(parsed.errors ?? {})) if (!['studentId', 'typeId', 'categoryId'].includes(field)) errors[field] = message
    if (!Object.keys(errors).length && !isError(parsed)) {
      const range = { start_month: parsed.startMonth, end_month: parsed.endMonth }
      const clash = othersOf(sql, parsed.studentId, parsed.typeId, 0).some(other => overlaps(other, range))
        || rows.some(other => other.studentId === parsed.studentId && other.typeId === parsed.typeId && overlaps({ start_month: other.startMonth, end_month: other.endMonth }, range))
      if (clash) errors[parsed.startMonth === null ? 'typeName' : 'startMonth'] = parsed.startMonth === null ? 'Siswa ini sudah punya beasiswa untuk jenis ini.' : 'Bulannya bertumpang tindih dengan beasiswa lain siswa ini untuk jenis yang sama.'
      else rows.push(parsed)
    }
    for (const [field, message] of Object.entries(errors)) issues.push({ row, field, message })
  })
  return issues.length ? { issues } : { rows }
}

export function previewScholarshipImport(sql: SqlStorage, userId: number, records: unknown): { issues: ImportIssue[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const checked = checkImport(sql, records)
  if (isError(checked)) return checked
  return { issues: 'issues' in checked ? checked.issues : [] }
}

/** All rows or none (every row is checked before the first is saved); each retariffs its lines as a single save would. */
export function importScholarships(sql: SqlStorage, userId: number, records: unknown): { created: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const checked = checkImport(sql, records)
  if (isError(checked)) return checked
  if ('issues' in checked) return invalid(`${checked.issues.length} sel perlu diperbaiki: ${checked.issues[0]!.message}`)
  for (const input of checked.rows) save(sql, actor, input, null)
  return { created: checked.rows.length }
}

// ---------- Copy to the next year ----------

/**
 * The previous year's scholarships that carry over into `yearId`: the same months, category and reduced tariff, on the
 * type of the same name and kind (monthly or one-time). Only for students still active with a class in `yearId`, an active category, a reduced
 * tariff below the student's tariff there, and months (or the one-time line) no scholarship of theirs on that type covers yet.
 */
export function copyableScholarships(sql: SqlStorage, yearId: number): { total: number; rows: (ScholarshipCopyItem & { input: ScholarshipInput })[] } {
  const year = sql.exec<{ start_year: number }>('SELECT start_year FROM schoolpay_academic_years WHERE id = ?', yearId).toArray()[0]
  const previous = year && sql.exec<{ id: number }>('SELECT id FROM schoolpay_academic_years WHERE start_year = ?', year.start_year - 1).toArray()[0]
  if (!previous) return { total: 0, rows: [] }
  const total = sql.exec<{ n: number }>('SELECT count(*) AS n FROM schoolpay_scholarships x JOIN schoolpay_payment_types t ON t.id = x.type_id WHERE t.year_id = ?', previous.id).one().n
  const found = sql.exec<{ id: number; student_id: number; type_id: number; category_id: number; start_month: number | null; end_month: number | null; reduced_tariff: number; basis: string; note: string
    student_name: string; nis: string; class_name: string; type_name: string; category_name: string; tariff: number }>(`
    SELECT x.id, x.student_id, nt.id AS type_id, x.category_id, x.start_month, x.end_month, x.reduced_tariff, x.basis, x.note,
      s.name AS student_name, s.nis, c.name AS class_name, nt.name AS type_name, k.name AS category_name, coalesce(g.amount, nt.amount) AS tariff
    FROM schoolpay_scholarships x
    JOIN schoolpay_payment_types pt ON pt.id = x.type_id AND pt.year_id = ?1
    JOIN schoolpay_payment_types nt ON nt.year_id = ?2 AND nt.kind = pt.kind AND nt.name = pt.name COLLATE NOCASE
    JOIN schoolpay_students s ON s.id = x.student_id AND s.status = 'aktif' AND s.archived_at IS NULL
    JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ?2
    JOIN schoolpay_classes c ON c.id = e.class_id
    JOIN schoolpay_scholarship_categories k ON k.id = x.category_id AND k.active = 1
    LEFT JOIN schoolpay_type_grade_tariffs g ON g.type_id = nt.id AND g.grade = c.grade
    WHERE x.reduced_tariff < coalesce(g.amount, nt.amount)
    ORDER BY k.name COLLATE NOCASE, s.name COLLATE NOCASE, x.id`, previous.id, yearId).toArray()
  const rows = found
    .filter(row => !othersOf(sql, row.student_id, row.type_id, 0).some(other => overlaps(other, row)))
    .map(row => ({
      sourceId: row.id, studentName: row.student_name, nis: row.nis, className: row.class_name, typeName: row.type_name, categoryName: row.category_name,
      startMonth: row.start_month, endMonth: row.end_month, reducedTariff: row.reduced_tariff, tariff: row.tariff,
      input: { studentId: row.student_id, typeId: row.type_id, categoryId: row.category_id, startMonth: row.start_month, endMonth: row.end_month, reducedTariff: row.reduced_tariff, basis: row.basis, note: row.note },
    }))
  return { total, rows }
}

/** What "Salin beasiswa" would copy into `yearId`, for the bendahara to pick from. */
export function scholarshipCopyPreview(sql: SqlStorage, userId: number, yearId: number | null): ScholarshipCopyPreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  if (!sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE id = ?', yearId).toArray().length) return notFound('Tahun ajaran')
  const { total, rows } = copyableScholarships(sql, yearId)
  return { total, items: rows.map(({ input: _, ...item }) => item) }
}

/**
 * Copies `copyableScholarships` into `yearId`; each retariffs the invoices already made, as a single save would.
 * `items` (optional, `[{ sourceId, reducedTariff? }]`) copies only those, with a new reduced tariff where given (below
 * the student's tariff in `yearId`); without it, all are copied unchanged. Everything is checked before anything is written.
 */
export function copyScholarships(sql: SqlStorage, userId: number, yearId: number | null, items: unknown = undefined): { copied: number; skipped: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  if (!sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE id = ?', yearId).toArray().length) return notFound('Tahun ajaran')
  const { total, rows } = copyableScholarships(sql, yearId)
  if (rows.length === 0) return conflict('Tidak ada beasiswa tahun lalu yang bisa disalin.')
  let inputs = rows.map(row => row.input)
  if (items !== undefined) {
    if (!Array.isArray(items) || items.length === 0 || items.length > 5000) return invalid('Pilih minimal satu beasiswa.')
    inputs = []
    const seen = new Set<number>()
    for (const entry of items) {
      const item = asRecord(entry)
      const sourceId = parseId(item?.sourceId)
      const row = rows.find(candidate => candidate.sourceId === sourceId)
      if (sourceId === null || seen.has(sourceId) || !row) return invalid('Ada beasiswa yang tidak bisa disalin; muat ulang halaman.')
      seen.add(sourceId)
      const reduced = item!.reducedTariff === undefined ? row.reducedTariff : amountValue(item!.reducedTariff)
      if (reduced === null || reduced >= row.tariff) return invalid(`Tarif beasiswa ${row.studentName} harus di bawah tarif ${row.typeName} (${rupiah(row.tariff)}).`)
      inputs.push({ ...row.input, reducedTariff: reduced })
    }
  }
  for (const input of inputs) {
    const saved = save(sql, actor, input, null)
    if (isError(saved)) return saved
  }
  return { copied: inputs.length, skipped: total - inputs.length }
}
