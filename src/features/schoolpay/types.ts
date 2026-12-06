import { allow } from './access'
import { writeAudit } from './audit'
import { conflict, invalid, isError, notFound, parseCopyTariffs, parseType, type GradeTariff, type PaymentType, type SchoolpayError, type TypeInput } from './contract'
import { activeYearId } from './masters'

// Payment types per academic year with optional per-grade tariffs (SPEC 5.1). Changing a type never changes invoices
// already made: tariff changes on invoices are explicit (invoices.ts, SPEC 5.3).

type Row = { id: number; year_id: number; name: string; kind: PaymentType['kind']; amount: number; sort: number; active: number; invoices: number; uninvoiced: number }
const SELECT = `SELECT t.id, t.year_id, t.name, t.kind, t.amount, t.sort, t.active,
  (SELECT count(*) FROM schoolpay_invoices i WHERE i.type_id = t.id) AS invoices,
  (SELECT count(*) FROM schoolpay_students s JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = t.year_id
    WHERE s.status = 'aktif' AND s.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM schoolpay_invoices i WHERE i.student_id = s.id AND i.type_id = t.id)) AS uninvoiced
  FROM schoolpay_payment_types t`

export const gradesOf = (sql: SqlStorage, typeId: number): GradeTariff[] =>
  sql.exec<{ grade: number; amount: number }>('SELECT grade, amount FROM schoolpay_type_grade_tariffs WHERE type_id = ? ORDER BY grade', typeId).toArray()

const paymentType = (sql: SqlStorage, row: Row): PaymentType => ({
  id: row.id, yearId: row.year_id, name: row.name, kind: row.kind, amount: row.amount, sort: row.sort, active: row.active === 1,
  grades: gradesOf(sql, row.id), invoices: row.invoices, uninvoiced: row.uninvoiced,
})

export const findType = (sql: SqlStorage, id: number) => sql.exec<Row>(`${SELECT} WHERE t.id = ?`, id).toArray()[0]
const nameTaken = (sql: SqlStorage, yearId: number, name: string, except = 0) =>
  sql.exec('SELECT 1 FROM schoolpay_payment_types WHERE year_id = ? AND name = ? COLLATE NOCASE AND id <> ?', yearId, name, except).toArray().length > 0

function saveGrades(sql: SqlStorage, typeId: number, grades: GradeTariff[]) {
  sql.exec('DELETE FROM schoolpay_type_grade_tariffs WHERE type_id = ?', typeId)
  for (const grade of grades) sql.exec('INSERT INTO schoolpay_type_grade_tariffs (type_id, grade, amount) VALUES (?, ?, ?)', typeId, grade.grade, grade.amount)
}

/** The types of `yearId` (the active year when null), in school order. Bendahara and kasir. */
export function listTypes(sql: SqlStorage, userId: number, yearId: number | null): { yearId: number | null; items: PaymentType[] } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const id = yearId ?? activeYearId(sql)
  if (id === null) return { yearId: null, items: [] }
  if (!sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE id = ?', id).toArray().length) return notFound('Tahun ajaran')
  return { yearId: id, items: sql.exec<Row>(`${SELECT} WHERE t.year_id = ? ORDER BY t.sort, t.name COLLATE NOCASE`, id).toArray().map(row => paymentType(sql, row)) }
}

export function createType(sql: SqlStorage, userId: number, yearId: number | null, value: unknown): PaymentType | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  if (!sql.exec('SELECT 1 FROM schoolpay_academic_years WHERE id = ?', yearId).toArray().length) return notFound('Tahun ajaran')
  const input = parseType(value)
  if (isError(input)) return input
  if (nameTaken(sql, yearId, input.name)) return invalid(`Jenis ${input.name} sudah ada di tahun ajaran ini.`, { name: 'Nama sudah dipakai.' })
  const id = insert(sql, yearId, input, null)
  return paymentType(sql, findType(sql, id)!)
}

function insert(sql: SqlStorage, yearId: number, input: TypeInput, copiedFrom: number | null): number {
  const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_payment_types (year_id, name, kind, amount, sort, active, copied_from) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    yearId, input.name, input.kind, input.amount, input.sort, input.active ? 1 : 0, copiedFrom).one().id
  saveGrades(sql, id, input.grades)
  return id
}

/** The kind is fixed once the type has invoices or scholarships (whose months follow it). Tariffs here apply to invoices made from now on. */
export function updateType(sql: SqlStorage, userId: number, id: number, value: unknown): PaymentType | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findType(sql, id)
  if (!row) return notFound('Jenis pembayaran')
  const input = parseType(value)
  if (isError(input)) return input
  if (nameTaken(sql, row.year_id, input.name, id)) return invalid(`Jenis ${input.name} sudah ada di tahun ajaran ini.`, { name: 'Nama sudah dipakai.' })
  if (row.invoices > 0 && input.kind !== row.kind) return conflict('Jenis ini sudah punya tagihan, jadi bulanan atau sekali bayar tidak bisa diubah.')
  if (input.kind !== row.kind && sql.exec('SELECT 1 FROM schoolpay_scholarships WHERE type_id = ? LIMIT 1', id).toArray().length) return conflict('Jenis ini sudah dipakai beasiswa, jadi bulanan atau sekali bayar tidak bisa diubah.')
  sql.exec('UPDATE schoolpay_payment_types SET name = ?, kind = ?, amount = ?, sort = ?, active = ? WHERE id = ?', input.name, input.kind, input.amount, input.sort, input.active ? 1 : 0, id)
  saveGrades(sql, id, input.grades)
  return paymentType(sql, findType(sql, id)!)
}

/** Only a type without invoices can be deleted. */
export function deleteType(sql: SqlStorage, userId: number, id: number): { ok: true } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const row = findType(sql, id)
  if (!row) return notFound('Jenis pembayaran')
  if (row.invoices > 0) return conflict(`${row.name} sudah punya tagihan, jadi tidak bisa dihapus. Nonaktifkan saja.`)
  if (sql.exec('SELECT 1 FROM schoolpay_scholarships WHERE type_id = ?', id).toArray().length) return conflict(`${row.name} dipakai beasiswa, jadi tidak bisa dihapus.`)
  sql.exec('UPDATE schoolpay_payment_types SET copied_from = NULL WHERE copied_from = ?', id)
  sql.exec('DELETE FROM schoolpay_payment_types WHERE id = ?', id)
  return { ok: true }
}

/**
 * "Salin dari tahun lalu": copies the chosen types of the previous year (tariffs included) into `yearId`. `typeIds` are
 * ids of that previous year's types; a chosen name the year already has is skipped and counted.
 */
export function copyTypes(sql: SqlStorage, userId: number, requested: number | null, typeIds: unknown, tariffInput: unknown = undefined): { copied: number; skipped: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const yearId = requested ?? activeYearId(sql)
  if (yearId === null) return invalid('Pilih tahun ajaran.')
  const year = sql.exec<{ start_year: number; name: string }>('SELECT start_year, name FROM schoolpay_academic_years WHERE id = ?', yearId).toArray()[0]
  if (!year) return notFound('Tahun ajaran')
  const previous = sql.exec<{ id: number; name: string }>('SELECT id, name FROM schoolpay_academic_years WHERE start_year = ?', year.start_year - 1).toArray()[0]
  if (!previous) return conflict(`Tahun ajaran ${year.start_year - 1}/${year.start_year} belum ada, jadi tidak ada yang disalin.`)
  const rows = sql.exec<Row>(`${SELECT} WHERE t.year_id = ? ORDER BY t.sort, t.id`, previous.id).toArray()
  if (rows.length === 0) return conflict(`Tahun ajaran ${previous.name} belum punya jenis pembayaran.`)
  if (!Array.isArray(typeIds) || typeIds.length === 0 || !typeIds.every(id => Number.isInteger(id) && id > 0)) return invalid('Pilih jenis pembayaran yang akan disalin.')
  const chosen = new Set(typeIds as number[])
  const picked = rows.filter(row => chosen.has(row.id))
  if (picked.length !== chosen.size) return invalid(`Ada jenis yang bukan milik ${previous.name}.`)
  const tariffs = parseCopyTariffs(tariffInput)
  if (!tariffs) return invalid('Tarif baru tidak valid.')
  if ([...tariffs.keys()].some(id => !chosen.has(id))) return invalid('Tarif baru hanya untuk jenis yang disalin.')
  let copied = 0
  for (const row of picked) {
    if (nameTaken(sql, yearId, row.name)) continue
    const tariff = tariffs.get(row.id) ?? { amount: row.amount, grades: gradesOf(sql, row.id) }
    insert(sql, yearId, { name: row.name, kind: row.kind, amount: tariff.amount, sort: row.sort, active: row.active === 1, grades: tariff.grades }, row.id)
    copied++
  }
  if (copied > 0) writeAudit(sql, actor, { action: 'Jenis pembayaran disalin', detail: { dari: previous.name, ke: year.name, jumlah: copied } })
  return { copied, skipped: picked.length - copied }
}
