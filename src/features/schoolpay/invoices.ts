import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { allow } from './access'
import { writeAudit } from './audit'
import {
  amountValue, asRecord, conflict, idList, invalid, isError, lineState, monthLabel, notFound, parseGenerate, parseId, parseTariffChange, SCHOOL_MONTHS, schoolOrder, text,
  type GenerateInput, type GeneratePreview, type Invoice, type InvoiceLine, type MissingType, type OverpaidLine, type YearGeneration, type SchoolpayError, type StudentInvoices, type TariffChangeInput, type TariffChangePreview,
} from './contract'
import { activeYearId } from './masters'
import { studentById } from './students'
import { findType, gradesOf } from './types'

// Invoices and their lines (SPEC 5.2–5.4). One invoice per student and type; a monthly type has 12 lines (July…June),
// a one-time type one line with month NULL. `base_tariff` is what the type (or a bulk change) gave, `tariff` what is
// owed now (after a scholarship or a manual change), `paid` the signed sum of posted payment lines.

// ---------- Scholarships on lines (SPEC 7) ----------

/** The reduced tariff a scholarship gives this student, type and month, or null. Months compare in school order. */
export function reducedTariff(sql: SqlStorage, studentId: number, typeId: number, month: number | null): number | null {
  if (month === null) return null
  const order = schoolOrder(month)
  const rows = sql.exec<{ start_month: number; end_month: number; reduced_tariff: number }>(
    'SELECT start_month, end_month, reduced_tariff FROM schoolpay_scholarships WHERE student_id = ? AND type_id = ?', studentId, typeId).toArray()
  const hit = rows.find(row => schoolOrder(row.start_month) <= order && order <= schoolOrder(row.end_month))
  return hit ? hit.reduced_tariff : null
}

// ---------- Generation ----------

type Candidate = { id: number; name: string; grade: number; has_invoice: number }

/** Students of the type's year matching the picks, active and not archived, with their grade that year. */
function candidates(sql: SqlStorage, yearId: number, typeId: number, input: GenerateInput): Candidate[] {
  const where = ["s.status = 'aktif'", 's.archived_at IS NULL']
  const values: SqlStorageValue[] = [typeId, yearId]
  const pick = (column: string, list: number[]) => { where.push(`${column} IN (${list.map(() => '?').join(', ')})`); values.push(...list) }
  if (input.classIds.length) pick('c.id', input.classIds)
  if (input.grades.length) pick('c.grade', input.grades)
  if (input.studentIds.length) pick('s.id', input.studentIds)
  return sql.exec<Candidate>(`SELECT s.id, s.name, c.grade, EXISTS (SELECT 1 FROM schoolpay_invoices i WHERE i.student_id = s.id AND i.type_id = ?) AS has_invoice
    FROM schoolpay_students s JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ? JOIN schoolpay_classes c ON c.id = e.class_id
    WHERE ${where.join(' AND ')} ORDER BY s.name COLLATE NOCASE`, ...values).toArray()
}

type Plan = { type: NonNullable<ReturnType<typeof findType>>; create: { studentId: number; amount: number }[]; preview: GeneratePreview }

/** Tariff per student: one amount for all when given, else the grade's tariff, else the type's default (port of planInvoiceTariffs). */
function plan(sql: SqlStorage, input: GenerateInput): Plan | SchoolpayError {
  const type = findType(sql, input.typeId)
  if (!type) return notFound('Jenis pembayaran')
  if (type.active !== 1) return conflict(`${type.name} nonaktif, jadi tidak bisa dibuatkan tagihan.`)
  const grades = new Map(gradesOf(sql, type.id).map(g => [g.grade, g.amount]))
  const groups = new Map<string, { label: string; count: number; amount: number; order: number }>()
  const create: Plan['create'] = []
  let skipped = 0
  for (const student of candidates(sql, type.year_id, type.id, input)) {
    if (student.has_invoice) { skipped++; continue }
    const own = input.amount === null ? grades.get(student.grade) : undefined
    const amount = input.amount ?? own ?? type.amount
    const [key, label, order] = input.amount !== null ? ['all', 'Semua siswa', 0] : own !== undefined ? [`g${student.grade}`, `Tingkat ${student.grade}`, student.grade] : ['default', 'Tarif umum', 0]
    const group = groups.get(key) ?? { label, count: 0, amount, order }
    group.count++
    groups.set(key, group)
    create.push({ studentId: student.id, amount })
  }
  const sorted = [...groups.values()].sort((a, b) => a.order - b.order).map(({ label, count, amount }) => ({ label, count, amount }))
  return { type, create, preview: { groups: sorted, create: create.length, skipped } }
}

export function previewGenerate(sql: SqlStorage, userId: number, value: unknown): GeneratePreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseGenerate(value)
  if (isError(input)) return input
  const planned = plan(sql, input)
  return isError(planned) ? planned : planned.preview
}

/** Creates the planned invoices; a student who already has one for the type is skipped (idempotent). */
export function generateInvoices(sql: SqlStorage, userId: number, value: unknown): GeneratePreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseGenerate(value)
  if (isError(input)) return input
  const planned = plan(sql, input)
  if (isError(planned)) return planned
  createPlanned(sql, planned)
  return planned.preview
}

function createPlanned(sql: SqlStorage, planned: Plan) {
  const months = planned.type.kind === 'monthly' ? SCHOOL_MONTHS : [null]
  for (const { studentId, amount } of planned.create) {
    const invoiceId = sql.exec<{ id: number }>('INSERT INTO schoolpay_invoices (student_id, type_id) VALUES (?, ?) RETURNING id', studentId, planned.type.id).one().id
    for (const month of months) {
      const tariff = reducedTariff(sql, studentId, planned.type.id, month) ?? amount
      sql.exec('INSERT INTO schoolpay_invoice_lines (invoice_id, month, base_tariff, tariff) VALUES (?, ?, ?, ?)', invoiceId, month, amount, tariff)
    }
  }
}

// ---------- Not invoiced ("belum ditagih") ----------

/**
 * SQL condition, for a query with a student `s` and their enrollment `e` in a year: an active payment type of that year
 * that the student has no invoice for. A cancelled invoice counts as one (as in generation): cancelling exempts a student.
 */
export const MISSING_INVOICE = `EXISTS (SELECT 1 FROM schoolpay_payment_types mt WHERE mt.year_id = e.year_id AND mt.active = 1
  AND NOT EXISTS (SELECT 1 FROM schoolpay_invoices mi WHERE mi.student_id = s.id AND mi.type_id = mt.id))`

/** SQL condition, for a query with a student `s`: a line of an invoice not cancelled is paid above its tariff ("lebih bayar"). */
export const OVERPAID_LINE = `EXISTS (SELECT 1 FROM schoolpay_invoice_lines ol JOIN schoolpay_invoices oi ON oi.id = ol.invoice_id
  WHERE oi.student_id = s.id AND oi.cancelled_at IS NULL AND ol.paid > ol.tariff)`

/** Active, not archived students with a class in `yearId` who miss an invoice of an active type of that year. */
export const uninvoicedCount = (sql: SqlStorage, yearId: number): number => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM schoolpay_students s
  JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ? AND e.class_id IS NOT NULL
  WHERE s.status = 'aktif' AND s.archived_at IS NULL AND ${MISSING_INVOICE}`, yearId).one().n

/**
 * The active types a student would get from generation now, in the active year and the one after it (registration and
 * re-registration for the next year start in January), with the tariff they would get. Oldest year first.
 */
export function missingTypes(sql: SqlStorage, studentId: number): MissingType[] {
  const year = activeYearId(sql)
  if (year === null) return []
  return sql.exec<{ id: number; name: string; kind: MissingType['kind']; amount: number; year_name: string }>(`SELECT t.id, t.name, t.kind, coalesce(g.amount, t.amount) AS amount, y.name AS year_name
    FROM schoolpay_students s JOIN schoolpay_enrollments e ON e.student_id = s.id JOIN schoolpay_classes c ON c.id = e.class_id
    JOIN schoolpay_academic_years y ON y.id = e.year_id
    JOIN schoolpay_payment_types t ON t.year_id = e.year_id AND t.active = 1
    LEFT JOIN schoolpay_type_grade_tariffs g ON g.type_id = t.id AND g.grade = c.grade
    WHERE s.id = ? AND s.status = 'aktif' AND s.archived_at IS NULL
      AND y.start_year BETWEEN (SELECT start_year FROM schoolpay_academic_years WHERE id = ?) AND (SELECT start_year + 1 FROM schoolpay_academic_years WHERE id = ?)
      AND NOT EXISTS (SELECT 1 FROM schoolpay_invoices i WHERE i.student_id = s.id AND i.type_id = t.id)
    ORDER BY y.start_year, t.sort, t.name COLLATE NOCASE`, studentId, year, year).toArray()
    .map(row => ({ typeId: row.id, name: row.name, kind: row.kind, amount: row.amount, yearName: row.year_name }))
}

/** Every active type of `yearId` for every student who has a class that year and no invoice of it yet. Bendahara only. */
export function generateYear(sql: SqlStorage, userId: number, yearId: number, apply: boolean): YearGeneration | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const types = sql.exec<{ id: number }>('SELECT id FROM schoolpay_payment_types WHERE year_id = ? AND active = 1 ORDER BY sort, name COLLATE NOCASE', yearId).toArray()
  const plans: Plan[] = []
  for (const { id } of types) {
    const planned = plan(sql, { typeId: id, classIds: [], grades: [], studentIds: [], amount: null })
    if (isError(planned)) return planned
    plans.push(planned)
  }
  if (apply) for (const planned of plans) createPlanned(sql, planned)
  return { types: plans.map(({ type, preview }) => ({ typeId: type.id, name: type.name, create: preview.create, skipped: preview.skipped })), create: plans.reduce((sum, p) => sum + p.preview.create, 0) }
}

/** `{ typeIds }`: invoices of those missing types for one student, as generation would make them. Bendahara only. */
export function invoiceStudent(sql: SqlStorage, userId: number, studentId: number, value: unknown): { created: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  if (!studentById(sql, studentId)) return notFound('Siswa')
  const typeIds = idList(asRecord(value)?.typeIds, 100)
  if (!typeIds || typeIds.length === 0) return invalid('Pilih jenis pembayaran.')
  const missing = new Set(missingTypes(sql, studentId).map(type => type.typeId))
  if (typeIds.some(id => !missing.has(id))) return conflict('Ada jenis yang sudah ditagihkan atau tidak berlaku untuk siswa ini. Muat ulang halaman.')
  const plans: Plan[] = []
  for (const typeId of typeIds) {
    const planned = plan(sql, { typeId, classIds: [], grades: [], studentIds: [studentId], amount: null })
    if (isError(planned)) return planned
    plans.push(planned)
  }
  for (const planned of plans) createPlanned(sql, planned)
  return { created: plans.length }
}

// ---------- Reading ----------

type InvoiceRow = { id: number; type_id: number; type_name: string; kind: Invoice['kind']; year_id: number; year_name: string; start_year: number; note: string; cancelled_at: string | null; cancel_reason: string | null }
type LineRow = { id: number; invoice_id: number; month: number | null; base_tariff: number; tariff: number; paid: number }

const INVOICES = `SELECT i.id, i.type_id, t.name AS type_name, t.kind, t.year_id, y.name AS year_name, y.start_year, i.note, i.cancelled_at, i.cancel_reason
  FROM schoolpay_invoices i JOIN schoolpay_payment_types t ON t.id = i.type_id JOIN schoolpay_academic_years y ON y.id = t.year_id`

export const toLine = (row: LineRow, startYear: number): InvoiceLine => ({
  id: row.id, month: row.month, label: monthLabel(row.month, startYear), baseTariff: row.base_tariff, tariff: row.tariff, paid: row.paid,
  remaining: row.tariff - row.paid, state: lineState(row.tariff, row.paid),
})

/** Invoices with their lines in school order. */
export function invoicesOf(sql: SqlStorage, where: string, ...values: SqlStorageValue[]): Invoice[] {
  const rows = sql.exec<InvoiceRow>(`${INVOICES} WHERE ${where} ORDER BY y.start_year DESC, t.sort, t.name COLLATE NOCASE`, ...values).toArray()
  if (rows.length === 0) return []
  const lines = sql.exec<LineRow>(`SELECT id, invoice_id, month, base_tariff, tariff, paid FROM schoolpay_invoice_lines WHERE invoice_id IN (${rows.map(() => '?').join(', ')})`, ...rows.map(row => row.id)).toArray()
  return rows.map(row => {
    const own = lines.filter(line => line.invoice_id === row.id).sort((a, b) => schoolOrder(a.month) - schoolOrder(b.month)).map(line => toLine(line, row.start_year))
    const tariff = own.reduce((sum, line) => sum + line.tariff, 0)
    const paid = own.reduce((sum, line) => sum + line.paid, 0)
    return {
      id: row.id, typeId: row.type_id, typeName: row.type_name, kind: row.kind, yearId: row.year_id, yearName: row.year_name, note: row.note,
      cancelled: row.cancelled_at !== null, cancelReason: row.cancel_reason, tariff, paid, remaining: tariff - paid, lines: own,
    }
  })
}

/** A student's invoices, every year, newest year first. Bendahara and kasir. */
export function studentInvoices(sql: SqlStorage, userId: number, studentId: number): StudentInvoices | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const student = studentById(sql, studentId)
  if (!student) return notFound('Siswa')
  return { student, invoices: invoicesOf(sql, 'i.student_id = ?', studentId), missing: missingTypes(sql, studentId) }
}

/** A payment that paid one invoice line: its signed amount on that line. A voided payment stays listed, marked. */
export type LinePayment = { transactionId: number; number: string; date: string; methodName: string; amount: number; voided: boolean }
type LinePaymentRow = { transaction_id: number; number: string; date: string; method_name: string; amount: number; voided_at: string | null }

/** The payments that paid an invoice line, oldest first (the history a line opens with). Bendahara and kasir. */
export function linePayments(sql: SqlStorage, userId: number, lineId: number): LinePayment[] | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  if (sql.exec('SELECT 1 FROM schoolpay_invoice_lines WHERE id = ?', lineId).toArray().length === 0) return notFound('Baris tagihan')
  const rows = sql.exec<LinePaymentRow>(`SELECT t.id AS transaction_id, t.number, t.date, m.name AS method_name, tl.amount, t.voided_at
    FROM schoolpay_transaction_lines tl JOIN schoolpay_transactions t ON t.id = tl.transaction_id JOIN schoolpay_methods m ON m.id = t.method_id
    WHERE tl.line_id = ? ORDER BY t.date, t.id`, lineId).toArray()
  return rows.map(row => ({ transactionId: row.transaction_id, number: row.number, date: row.date, methodName: row.method_name, amount: row.amount, voided: row.voided_at !== null }))
}

export type TypeInvoiceRow = { id: number; studentId: number; nis: string; studentName: string; className: string | null; cancelled: boolean; tariff: number; paid: number; overpaid: number }
type TypeRow = { id: number; student_id: number; nis: string; student_name: string; class_name: string | null; cancelled_at: string | null; tariff: number; paid: number; overpaid: number }

const TYPE_INVOICES: ListSpec = { search: "(s.name || ' ' || s.nis)", sort: { name: 's.name COLLATE NOCASE', class: 'c.name COLLATE NOCASE' }, defaultSort: 'name', facets: {}, tieBreaker: 'i.id' }

/** The invoices of one type (for picking invoices to retariff): q, sort, page, size, kelas. Bendahara only. */
export function typeInvoices(sql: SqlStorage, userId: number, typeId: number, search: string): (ListPage<TypeInvoiceRow>) | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const type = findType(sql, typeId)
  if (!type) return notFound('Jenis pembayaran')
  const params = new URLSearchParams(search)
  const where = ['i.type_id = ?']
  const values: SqlStorageValue[] = [typeId]
  const kelas = parseId(params.get('kelas'))
  if (kelas) { where.push('c.id = ?'); values.push(kelas) }
  const from = `schoolpay_invoices i JOIN schoolpay_students s ON s.id = i.student_id
    LEFT JOIN schoolpay_enrollments e ON e.student_id = s.id AND e.year_id = ${Math.trunc(type.year_id)} LEFT JOIN schoolpay_classes c ON c.id = e.class_id`
  const page = listPage<TypeRow>(sql, from, `i.id, s.id AS student_id, s.nis, s.name AS student_name, c.name AS class_name, i.cancelled_at,
    (SELECT coalesce(sum(tariff), 0) FROM schoolpay_invoice_lines l WHERE l.invoice_id = i.id) AS tariff,
    (SELECT coalesce(sum(paid), 0) FROM schoolpay_invoice_lines l WHERE l.invoice_id = i.id) AS paid,
    (SELECT coalesce(sum(max(paid - tariff, 0)), 0) FROM schoolpay_invoice_lines l WHERE l.invoice_id = i.id) AS overpaid`,
    TYPE_INVOICES, parseListQuery(params, TYPE_INVOICES), { where: where.join(' AND '), params: values })
  return {
    total: page.total,
    items: page.items.map(row => ({ id: row.id, studentId: row.student_id, nis: row.nis, studentName: row.student_name, className: row.class_name, cancelled: row.cancelled_at !== null, tariff: row.tariff, paid: row.paid, overpaid: row.overpaid })),
  }
}

// ---------- Tariff changes (SPEC 5.3) ----------

type Target = { line_id: number; invoice_id: number; student_id: number; student_name: string; month: number | null; tariff: number; paid: number; start_year: number }

/** The lines a bulk change touches: open invoices of the type (all, or the picked ones), the picked months (or all). */
function targets(sql: SqlStorage, input: TariffChangeInput): Target[] | SchoolpayError {
  const type = findType(sql, input.typeId)
  if (!type) return notFound('Jenis pembayaran')
  if (type.kind === 'once' && input.months) return invalid('Jenis sekali bayar tidak punya bulan.')
  const where = ['i.type_id = ?', 'i.cancelled_at IS NULL']
  const values: SqlStorageValue[] = [input.typeId]
  if (input.invoiceIds) { where.push(`i.id IN (${input.invoiceIds.map(() => '?').join(', ')})`); values.push(...input.invoiceIds) }
  if (input.months) { where.push(`l.month IN (${input.months.map(() => '?').join(', ')})`); values.push(...input.months) }
  return sql.exec<Target>(`SELECT l.id AS line_id, i.id AS invoice_id, s.id AS student_id, s.name AS student_name, l.month, l.tariff, l.paid, y.start_year
    FROM schoolpay_invoice_lines l JOIN schoolpay_invoices i ON i.id = l.invoice_id JOIN schoolpay_students s ON s.id = i.student_id
    JOIN schoolpay_payment_types t ON t.id = i.type_id JOIN schoolpay_academic_years y ON y.id = t.year_id
    WHERE ${where.join(' AND ')} ORDER BY s.name COLLATE NOCASE, i.id`, ...values).toArray()
}

/** What a line owes after a bulk change: a scholarship month keeps its reduced tariff. */
const newTariff = (sql: SqlStorage, target: Target, input: TariffChangeInput) => reducedTariff(sql, target.student_id, input.typeId, target.month) ?? input.tariff

function previewOf(sql: SqlStorage, list: Target[], input: TariffChangeInput): TariffChangePreview {
  const overpaid: OverpaidLine[] = []
  for (const target of list) {
    const tariff = newTariff(sql, target, input)
    if (target.paid > tariff) overpaid.push({ invoiceId: target.invoice_id, studentName: target.student_name, label: monthLabel(target.month, target.start_year), tariff, paid: target.paid, over: target.paid - tariff })
  }
  return { lines: list.length, invoices: new Set(list.map(target => target.invoice_id)).size, overpaid }
}

/** Reads only: how many lines change and which become overpaid, by how much. */
export function previewTariffChange(sql: SqlStorage, userId: number, value: unknown): TariffChangePreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseTariffChange(value)
  if (isError(input)) return input
  const list = targets(sql, input)
  return isError(list) ? list : previewOf(sql, list, input)
}

/** Sets the type's tariff (base and owed) on the picked lines. Lowering below `paid` is allowed: the line becomes overpaid. */
export function applyTariffChange(sql: SqlStorage, userId: number, value: unknown): TariffChangePreview | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const input = parseTariffChange(value)
  if (isError(input)) return input
  const list = targets(sql, input)
  if (isError(list)) return list
  if (list.length === 0) return invalid('Tidak ada baris tagihan yang cocok.')
  const result = previewOf(sql, list, input)
  for (const target of list) sql.exec('UPDATE schoolpay_invoice_lines SET base_tariff = ?, tariff = ? WHERE id = ?', input.tariff, newTariff(sql, target, input), target.line_id)
  const type = findType(sql, input.typeId)!
  writeAudit(sql, actor, { action: 'Tarif tagihan diubah massal', detail: {
    jenis: type.name, tarifBaru: input.tariff, baris: result.lines, tagihan: result.invoices, bulan: input.months ?? 'semua', lebihBayar: result.overpaid.length,
    lama: [...new Set(list.map(target => target.tariff))].slice(0, 10),
  } })
  return result
}

/** `{ lines: [{ id, tariff }] }`: the admin's own tariff per line of one invoice. Each change is audited with old and new. */
export function editInvoiceLines(sql: SqlStorage, userId: number, invoiceId: number, value: unknown): Invoice | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const invoice = invoicesOf(sql, 'i.id = ?', invoiceId)[0]
  if (!invoice) return notFound('Tagihan')
  if (invoice.cancelled) return conflict('Tagihan ini sudah dibatalkan.')
  const raw = asRecord(value)?.lines
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) return invalid('Isi tarif baris yang diubah.')
  const changes: { line: InvoiceLine; tariff: number }[] = []
  for (const entry of raw) {
    const row = asRecord(entry)
    const line = invoice.lines.find(l => l.id === parseId(row?.id))
    const tariff = amountValue(row?.tariff)
    if (!line || tariff === null) return invalid('Baris atau tarif tidak valid (paling kecil 0).')
    if (changes.some(change => change.line.id === line.id)) return invalid('Satu baris hanya boleh muncul sekali.')
    if (tariff !== line.tariff) changes.push({ line, tariff })
  }
  for (const { line, tariff } of changes) sql.exec('UPDATE schoolpay_invoice_lines SET tariff = ? WHERE id = ?', tariff, line.id)
  if (changes.length) {
    const student = sql.exec<{ name: string; nis: string }>('SELECT s.name, s.nis FROM schoolpay_students s JOIN schoolpay_invoices i ON i.student_id = s.id WHERE i.id = ?', invoiceId).one()
    writeAudit(sql, actor, { action: 'Tarif tagihan diubah', detail: {
      siswa: `${student.name} (${student.nis})`, jenis: `${invoice.typeName} ${invoice.yearName}`,
      perubahan: changes.map(({ line, tariff }) => ({ bulan: line.label, lama: line.tariff, baru: tariff, terbayar: line.paid })),
    } })
  }
  return invoicesOf(sql, 'i.id = ?', invoiceId)[0]!
}

/** `{ reason }`. Only an invoice with nothing paid (every line `paid = 0`) can be cancelled. */
export function cancelInvoice(sql: SqlStorage, userId: number, invoiceId: number, value: unknown): Invoice | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara')
  if (isError(actor)) return actor
  const invoice = invoicesOf(sql, 'i.id = ?', invoiceId)[0]
  if (!invoice) return notFound('Tagihan')
  if (invoice.cancelled) return conflict('Tagihan ini sudah dibatalkan.')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi (paling banyak 300 karakter).')
  if (invoice.lines.some(line => line.paid !== 0)) return conflict('Tagihan ini sudah ada pembayarannya. Batalkan pembayarannya atau selesaikan lebih bayarnya dulu.')
  sql.exec("UPDATE schoolpay_invoices SET cancelled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), cancel_reason = ? WHERE id = ?", reason, invoiceId)
  const student = sql.exec<{ name: string; nis: string }>('SELECT s.name, s.nis FROM schoolpay_students s JOIN schoolpay_invoices i ON i.student_id = s.id WHERE i.id = ?', invoiceId).one()
  writeAudit(sql, actor, { action: 'Tagihan dibatalkan', detail: { siswa: `${student.name} (${student.nis})`, jenis: `${invoice.typeName} ${invoice.yearName}`, total: invoice.tariff, alasan: reason } })
  return invoicesOf(sql, 'i.id = ?', invoiceId)[0]!
}
