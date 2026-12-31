// Shared by routes, server code and the browser: types and input parsing. No React, Hono, or database imports.

/** Bendahara is a core admin; kasir a member with a `schoolpay_staff` row; wali a member linked to students (SPEC 2, 9). */
export type Role = 'bendahara' | 'kasir' | 'wali'

/** Bendahara or kasir: the school's staff, as opposed to a guardian. */
export const isStaff = (role: Role | null | undefined): role is 'bendahara' | 'kasir' => role === 'bendahara' || role === 'kasir'

/**
 * ProjectConfig `username.normalize`: a phone number typed any common way (`0812-3456-7890`, `+62 812…`) becomes its
 * stored digits (`62812…`), so guardians sign in with their number; anything else (staff usernames) stays as typed.
 */
export const loginName = (typed: string): string => (/^[+\d\s().-]+$/.test(typed.trim()) ? phoneValue(typed.trim()) : null) ?? typed

/** What the browser learns about the signed-in account. It only hides menu entries; every RPC resolves the actor again. */
export type Me = {
  role: Role | null; /** Today in the school's timezone. */ today: string
  /** For printed reports: who prints, and the school's letterhead. */ username: string; school: ReceiptSchool
  /** Sample data (SPEC 13.2): `running` while the seed runs or after it stopped, `ready` when complete. */ demo: DemoState
  /** Bendahara only: the onboarding wizard is still to be done (SPEC 13.1). */ onboarding: boolean
  /** An academic year exists; until then a kasir sees "Sekolah belum disiapkan". */ ready: boolean
}
export type DemoState = 'running' | 'ready' | null
/** What a reset asks the bendahara to type (SPEC 13.3). */
export const RESET_WORD = 'RESET'

/**
 * One write of the sample-data seed, sent in batches to `POST /api/schoolpay/onboarding/demo-batch` (SPEC 13.2): a
 * payment (with `voidReason`: recorded, voided and recorded again) or a savings entry, each with the body of its own route.
 */
export type DemoBatchOp = { pay: Record<string, unknown>; voidReason?: string } | { savings: Record<string, unknown> }
/** The most writes one batch takes. */
export const DEMO_BATCH_MAX = 250

/** The error shape every server function returns; `reply()` in http.ts turns it into a JSON error. */
export type SchoolpayError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429; /** Field messages of a 400 for a form. */ errors?: Record<string, string> }

export const isError = (value: unknown): value is SchoolpayError =>
  !!value && typeof value === 'object' && 'error' in value && 'status' in value

export const forbidden: SchoolpayError = { error: 'Anda tidak punya akses ke halaman ini.', status: 403 }
export const notFound = (what = 'Data'): SchoolpayError => ({ error: `${what} tidak ditemukan.`, status: 404 })
export const invalid = (error: string, errors?: Record<string, string>): SchoolpayError => ({ error, status: 400, ...(errors ? { errors } : {}) })
export const conflict = (error: string): SchoolpayError => ({ error, status: 409 })

/** A positive integer id from a URL parameter or a JSON value, or null. */
export function parseId(value: unknown): number | null {
  const number = typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : typeof value === 'number' ? value : NaN
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

/** A JSON object body, or null. */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

/** A trimmed string of 1..max characters (or 0..max with `optional`), else null. */
export function text(value: unknown, max: number, optional = false): string | null {
  if (typeof value !== 'string') return optional && (value === undefined || value === null) ? '' : null
  const trimmed = value.trim()
  return trimmed.length > max || (!optional && !trimmed) ? null : trimmed
}

/** A calendar date `YYYY-MM-DD` that exists, else null. */
export function dateValue(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null
}

/** An amount of rupiah: a safe integer, at least `min`. */
export function amountValue(value: unknown, min = 0): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : null
}

export const MONTH_NAMES = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/** Months of a school year in order: July to June. */
export const SCHOOL_MONTHS = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]

/** `Rp 1.250.000`, with a minus sign for a negative amount. */
export function rupiah(amount: number): string {
  return `${amount < 0 ? '−' : ''}Rp ${Math.abs(amount).toLocaleString('id-ID')}`
}

// ---------- Masters (PLAN phase 1) ----------

export type AcademicYear = { id: number; name: string; startYear: number; active: boolean; classes: number; students: number }
export type SchoolClass = { id: number; yearId: number; name: string; grade: number; students: number }
export type MethodKind = 'cash' | 'transfer' | 'savings' | 'offset'
export type PaymentMethod = { id: number; name: string; kind: MethodKind; active: boolean; sort: number; /** Seeded rows (savings, offset): kind and active are fixed. */ system: boolean }
export type Cashier = { userId: number; username: string; active: boolean; createdAt: string }
/** Member accounts that are not cashiers yet, for "add an existing account". */
export type CashierList = { items: Cashier[]; candidates: { userId: number; username: string }[] }
export type AuditRow = { id: number; at: string; username: string; action: string; detail: Record<string, unknown> }

export const METHOD_KIND_LABEL: Record<MethodKind, string> = { cash: 'Tunai', transfer: 'Transfer', savings: 'Tabungan', offset: 'Pemindahan' }

/** `{ startYear }` → the year `2026/2027`. */
export function parseYear(value: unknown): { startYear: number; name: string } | SchoolpayError {
  const startYear = asRecord(value)?.startYear
  if (typeof startYear !== 'number' || !Number.isInteger(startYear) || startYear < 2000 || startYear > 2998) return invalid('Tahun mulai tidak valid (2000–2998).', { startYear: 'Tahun mulai 2000–2998.' })
  return { startYear, name: `${startYear}/${startYear + 1}` }
}

/** A grade 1–12 from a number or a string. */
export function gradeValue(value: unknown): number | null {
  const grade = typeof value === 'string' && /^\d{1,2}$/.test(value.trim()) ? Number(value.trim()) : value
  return typeof grade === 'number' && Number.isInteger(grade) && grade >= 1 && grade <= 12 ? grade : null
}

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 }

/** The grade a class name starts with, Arabic or Roman (7A → 7, X IPA 1 → 10, XII-2 → 12), else null. A guess the user can change. */
export function gradeFromName(name: string): number | null {
  const arabic = /^\s*(\d{1,2})(?!\d)/.exec(name)
  if (arabic) return gradeValue(Number(arabic[1]))
  // Capitals only, and not followed by a small letter, so a word such as "Ibnu Sina" is not read as grade 1.
  const roman = /^\s*([IVX]+)(?![a-z])/.exec(name)
  return roman ? ROMAN[roman[1]!] ?? null : null
}

export function parseClass(value: unknown): { name: string; grade: number } | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 60)
  if (!name) errors.name = 'Nama kelas wajib diisi (paling banyak 60 karakter).'
  const grade = gradeValue(input.grade)
  if (grade === null) errors.grade = 'Tingkat 1–12.'
  return Object.keys(errors).length ? invalid(Object.values(errors)[0]!, errors) : { name: name!, grade: grade! }
}

/** Create (`kind` required, cash or transfer) or edit (`active`, no kind) a payment method. */
export function parseMethod(value: unknown, creating: boolean): { name: string; kind: 'cash' | 'transfer' | null; active: boolean; sort: number } | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 60)
  if (!name) errors.name = 'Nama metode wajib diisi (paling banyak 60 karakter).'
  const kind = creating ? (input.kind === 'cash' || input.kind === 'transfer' ? input.kind : null) : null
  if (creating && !kind) errors.kind = 'Pilih jenis: tunai atau transfer.'
  const sort = input.sort === undefined ? 0 : input.sort
  if (typeof sort !== 'number' || !Number.isInteger(sort) || sort < 0 || sort > 999) errors.sort = 'Urutan 0–999.'
  const active = input.active === undefined ? true : input.active
  if (typeof active !== 'boolean') errors.active = 'Status aktif tidak valid.'
  return Object.keys(errors).length ? invalid(Object.values(errors)[0]!, errors) : { name: name!, kind, active: active as boolean, sort: sort as number }
}

// ---------- Students (PLAN phase 1) ----------

export type StudentStatus = 'aktif' | 'lulus' | 'keluar'
export const STUDENT_STATUSES: StudentStatus[] = ['aktif', 'lulus', 'keluar']
export const STUDENT_STATUS_LABEL: Record<StudentStatus, string> = { aktif: 'Aktif', lulus: 'Lulus', keluar: 'Keluar' }
export type Gender = '' | 'L' | 'P'

/** A student with the class of the year asked for (the active year by default), or none. */
export type Student = {
  id: number; nis: string; name: string; gender: Gender; guardianName: string; guardianPhone: string
  status: StudentStatus; archived: boolean; classId: number | null; className: string | null; grade: number | null
  /** The academic year of `className`: the year asked for, or the student's latest year in a search over all years. */
  classYear: string | null
}
export type StudentInput = { nis: string; name: string; gender: Gender; guardianName: string; guardianPhone: string; classId: number | null }
export type ImportIssue = { row: number; field?: string; message: string }

/** Students of one class who may move on at year end, and the classes of the next year. */
export type PromotionPreview = {
  fromYear: string; toYear: { id: number; name: string } | null
  students: { id: number; nis: string; name: string; movedTo: string | null }[]
  targets: { id: number; name: string; grade: number }[]
}
export type PromotionResult = { moved: number; graduated: number; skipped: { name: string; message: string }[] }

/** Digits of a phone number, `08…` turned into `628…`; 9–15 digits. */
export function phoneValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let digits = value.replace(/[\s().+-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  return digits.length >= 9 && digits.length <= 15 ? digits : null
}

/** `L`, `P`, a word for either, or empty. Null when unrecognised. */
export function genderValue(value: unknown): Gender | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const word = value.trim().toLowerCase()
  if (!word) return ''
  if (['l', 'lk', 'laki-laki', 'laki laki', 'pria'].includes(word)) return 'L'
  if (['p', 'pr', 'perempuan', 'wanita'].includes(word)) return 'P'
  return null
}

/** The fields of a student; `classId` is optional (null: no class). */
export function parseStudent(value: unknown): StudentInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const nis = text(typeof input.nis === 'number' ? String(input.nis) : input.nis, 30)
  if (!nis) errors.nis = 'NIS wajib diisi (paling banyak 30 karakter).'
  const name = text(input.name, 120)
  if (!name) errors.name = 'Nama wajib diisi (paling banyak 120 karakter).'
  const gender = genderValue(input.gender)
  if (gender === null) errors.gender = 'Jenis kelamin L atau P.'
  const guardianName = text(input.guardianName, 120, true)
  if (guardianName === null) errors.guardianName = 'Nama wali paling banyak 120 karakter.'
  const phoneRaw = typeof input.guardianPhone === 'string' ? input.guardianPhone.trim() : input.guardianPhone ?? ''
  const guardianPhone = phoneRaw === '' ? '' : phoneValue(phoneRaw)
  if (guardianPhone === null) errors.guardianPhone = 'Nomor HP wali 9–15 angka.'
  const classId = input.classId === undefined || input.classId === null || input.classId === '' ? null : parseId(input.classId)
  if (classId === null && input.classId !== undefined && input.classId !== null && input.classId !== '') errors.classId = 'Kelas tidak valid.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { nis: nis!, name: name!, gender: gender!, guardianName: guardianName!, guardianPhone: guardianPhone!, classId }
}

// ---------- Payment types and invoices (PLAN phase 2) ----------

export type TypeKind = 'monthly' | 'once'
export type GradeTariff = { grade: number; amount: number }
export type PaymentType = {
  id: number; yearId: number; name: string; kind: TypeKind; amount: number; sort: number; active: boolean
  grades: GradeTariff[]; /** Invoices of this type, cancelled ones included. */ invoices: number
  /** Active students of the type's year with a class and no invoice of it: what "Buat tagihan" for everyone would make. */
  uninvoiced: number
}
export type TypeInput = { name: string; kind: TypeKind; amount: number; sort: number; active: boolean; grades: GradeTariff[] }

/** SPEC 5.4. A line with tariff 0 and nothing paid is lunas. */
export type LineState = 'belum' | 'sebagian' | 'lunas' | 'lebih'
export const LINE_STATE_LABEL: Record<LineState, string> = { belum: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', lebih: 'Lebih bayar' }
export function lineState(tariff: number, paid: number): LineState {
  if (paid > tariff) return 'lebih'
  if (paid === tariff) return 'lunas'
  return paid === 0 ? 'belum' : 'sebagian'
}

/** "Juli 2026" for month 7 of the year starting 2026; "Januari 2027" for month 1. Null month: a one-time line. */
export function monthLabel(month: number | null, startYear: number): string {
  if (month === null) return 'Sekali bayar'
  return `${MONTH_NAMES[month]} ${month >= 7 ? startYear : startYear + 1}`
}

/** Position of a month in the school year (July = 0 … June = 11); a one-time line comes first. */
export const schoolOrder = (month: number | null) => month === null ? -1 : SCHOOL_MONTHS.indexOf(month)

export type InvoiceLine = { id: number; month: number | null; label: string; baseTariff: number; tariff: number; paid: number; remaining: number; state: LineState }
export type Invoice = {
  id: number; typeId: number; typeName: string; kind: TypeKind; yearId: number; yearName: string; note: string
  cancelled: boolean; cancelReason: string | null; tariff: number; paid: number; remaining: number; lines: InvoiceLine[]
}
/** An active type of the active or the next year a student has no invoice for yet, with the tariff generation would give. */
export type MissingType = { typeId: number; name: string; kind: TypeKind; amount: number; yearName: string }
/** What generating every active type of a year makes (or would make), per type. */
export type YearGeneration = { types: { typeId: number; name: string; create: number; skipped: number }[]; create: number }
/** `missing`: the active and next year's types not invoiced yet ("belum ditagih"). */
export type StudentInvoices = { student: Student; invoices: Invoice[]; missing: MissingType[] }

/** Who gets an invoice: picked classes, grades or students of the type's year (none of them: every student of the year). */
export type GenerateInput = { typeId: number; classIds: number[]; grades: number[]; studentIds: number[]; amount: number | null }
export type GeneratePreview = { groups: { label: string; count: number; amount: number }[]; create: number; skipped: number }
export type TariffChangeInput = { typeId: number; invoiceIds: number[] | null; months: number[] | null; tariff: number }
export type OverpaidLine = { invoiceId: number; studentName: string; label: string; tariff: number; paid: number; over: number }
export type TariffChangePreview = { lines: number; invoices: number; overpaid: OverpaidLine[] }

/** A list of ids, deduplicated; null when any is not an id. */
export const idList = (value: unknown, max = 5000): number[] | null => {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > max) return null
  const ids = value.map(parseId)
  return ids.includes(null) ? null : [...new Set(ids as number[])]
}

export function parseType(value: unknown): TypeInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 100)
  if (!name) errors.name = 'Nama jenis pembayaran wajib diisi (paling banyak 100 karakter).'
  const kind = input.kind === 'monthly' || input.kind === 'once' ? input.kind : null
  if (!kind) errors.kind = 'Pilih bulanan atau sekali bayar.'
  const amount = amountValue(input.amount)
  if (amount === null) errors.amount = 'Tarif tidak valid.'
  const sort = input.sort === undefined ? 0 : input.sort
  if (typeof sort !== 'number' || !Number.isInteger(sort) || sort < 0 || sort > 999) errors.sort = 'Urutan 0–999.'
  const active = input.active === undefined ? true : input.active
  if (typeof active !== 'boolean') errors.active = 'Status aktif tidak valid.'
  const grades = gradeTariffs(input.grades)
  if (!grades) errors.grades = 'Tarif per tingkat tidak valid.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { name: name!, kind: kind!, amount: amount!, sort: sort as number, active: active as boolean, grades: grades! }
}

/** Tariffs per grade, `[{ grade, amount }]` (absent: none), sorted by grade; null when malformed or a grade repeats. */
function gradeTariffs(value: unknown): GradeTariff[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 12) return null
  const grades: GradeTariff[] = []
  for (const entry of value) {
    const row = asRecord(entry)
    const grade = gradeValue(row?.grade)
    const amount = amountValue(row?.amount)
    if (grade === null || amount === null || grades.some(g => g.grade === grade)) return null
    grades.push({ grade, amount })
  }
  return grades.sort((a, b) => a.grade - b.grade)
}

/**
 * Copying types to the next year, `tariffs` (optional): new tariffs for some of them, `[{ typeId, amount, grades }]`;
 * a type left out keeps its tariffs. Null when malformed.
 */
export function parseCopyTariffs(value: unknown): Map<number, { amount: number; grades: GradeTariff[] }> | null {
  const tariffs = new Map<number, { amount: number; grades: GradeTariff[] }>()
  if (value === undefined || value === null) return tariffs
  if (!Array.isArray(value) || value.length > 100) return null
  for (const entry of value) {
    const row = asRecord(entry)
    const typeId = parseId(row?.typeId)
    const amount = amountValue(row?.amount)
    const grades = gradeTariffs(row?.grades)
    if (typeId === null || amount === null || !grades || tariffs.has(typeId)) return null
    tariffs.set(typeId, { amount, grades })
  }
  return tariffs
}

export function parseGenerate(value: unknown): GenerateInput | SchoolpayError {
  const input = asRecord(value)
  const typeId = parseId(input?.typeId)
  if (typeId === null) return invalid('Pilih jenis pembayaran.')
  const classIds = idList(input?.classIds)
  const studentIds = idList(input?.studentIds)
  const grades = input?.grades === undefined ? [] : Array.isArray(input.grades) ? input.grades.map(gradeValue) : null
  if (!classIds || !studentIds || !grades || grades.includes(null)) return invalid('Pilihan siswa tidak valid.')
  const amount = input?.amount === undefined || input.amount === null ? null : amountValue(input.amount)
  if (amount === null && input?.amount !== undefined && input.amount !== null) return invalid('Tarif tidak valid.')
  return { typeId, classIds, grades: grades as number[], studentIds, amount }
}

export function parseTariffChange(value: unknown): TariffChangeInput | SchoolpayError {
  const input = asRecord(value)
  const typeId = parseId(input?.typeId)
  if (typeId === null) return invalid('Pilih jenis pembayaran.')
  const invoiceIds = input?.invoiceIds === undefined || input.invoiceIds === null ? null : idList(input.invoiceIds)
  if (invoiceIds !== null && invoiceIds.length === 0) return invalid('Pilih minimal satu tagihan.')
  if (input?.invoiceIds !== undefined && input.invoiceIds !== null && invoiceIds === null) return invalid('Pilihan tagihan tidak valid.')
  let months: number[] | null = null
  if (input?.months !== undefined && input.months !== null) {
    if (!Array.isArray(input.months) || input.months.length === 0 || input.months.some(m => typeof m !== 'number' || !Number.isInteger(m) || m < 1 || m > 12)) return invalid('Pilihan bulan tidak valid.')
    months = [...new Set(input.months as number[])]
  }
  const tariff = amountValue(input?.tariff)
  if (tariff === null) return invalid('Tarif baru tidak valid (paling kecil 0).')
  return { typeId, invoiceIds, months, tariff }
}

// ---------- Cashier, receipts, savings (PLAN phases 3–5) ----------

export type PayLineInput = { lineId: number; amount: number }
/** `date` null: today. A negative amount takes credit off an overpaid line (bendahara only, SPEC 6.4). */
export type PayInput = { studentId: number; methodId: number; date: string | null; note: string; lines: PayLineInput[] }

export type TransactionLine = { lineId: number; typeName: string; yearName: string; label: string; amount: number; /** What is left on the line now. */ remaining: number }
export type Transaction = {
  id: number; number: string; token: string; date: string; studentId: number; studentName: string; nis: string; className: string | null
  methodName: string; methodKind: MethodKind; total: number; note: string; recordedBy: string | null; createdAt: string
  voided: boolean; voidedAt: string | null; voidedBy: string | null; voidReason: string | null; printed: number
  /** The savings entry the payment drew from or paid into (method Tabungan). */ savings: { number: string; type: SavingsType } | null
  lines: TransactionLine[]
}
/** One row of the transactions list. */
export type TransactionRow = { id: number; number: string; date: string; studentId: number; studentName: string; nis: string; methodName: string; total: number; recordedBy: string | null; voided: boolean }
/** `demo`: sample data (SPEC 13.2), stamped CONTOH on paper. */
export type ReceiptSchool = { schoolName: string; schoolAddress: string; footer: string; demo: boolean }
export type Receipt = Transaction & ReceiptSchool & { guardianPhone: string; /** The cashier may void it now. */ voidable: boolean }

export type SavingsType = 'deposit' | 'withdrawal'
export type SavingsEntry = {
  id: number; number: string; date: string; type: SavingsType; amount: number; methodName: string; note: string; recordedBy: string | null
  transactionId: number | null; transactionNumber: string | null; voided: boolean; voidReason: string | null; createdAt: string
  /** The balance after this entry, counting only entries not voided (null for a voided one). */ balance: number | null
  /** The caller may void it on its own (not linked to a transaction). */ voidable: boolean; printed: number
}
/** A student's savings: balance now, the balance before the period asked for, and that period's entries (oldest first). */
export type StudentSavings = { student: Student; balance: number; opening: number; entries: SavingsEntry[]; school: ReceiptSchool }
export type SavingsInput = { studentId: number; type: SavingsType; amount: number; methodId: number; date: string | null; note: string }

/** One open line for the cashier: what is left (positive) or overpaid (negative remaining). */
export type OpenLine = InvoiceLine & { invoiceId: number; typeName: string; yearName: string }

/**
 * A line is due from the first day of its month (`today` is `YYYY-MM-DD`); a one-time line always is, as in the arrears
 * report. The year's start is read from its name, always `YYYY/YYYY+1` (masters.ts).
 */
export function lineIsDue(line: { month: number | null; yearName: string }, today: string): boolean {
  if (line.month === null) return true
  const start = Number(line.yearName.slice(0, 4))
  return `${line.month >= 7 ? start : start + 1}-${String(line.month).padStart(2, '0')}` <= today.slice(0, 7)
}
/** A student's money over their invoices not cancelled: due and unpaid by `today`, all that is left, and overpaid. */
export function invoiceTotals(invoices: Invoice[], today: string): { arrears: number; remaining: number; overpaid: number } {
  const totals = { arrears: 0, remaining: 0, overpaid: 0 }
  for (const invoice of invoices) {
    if (invoice.cancelled) continue
    for (const line of invoice.lines) {
      totals.remaining += Math.max(0, line.remaining)
      totals.overpaid += Math.max(0, -line.remaining)
      if (lineIsDue({ month: line.month, yearName: invoice.yearName }, today)) totals.arrears += Math.max(0, line.remaining)
    }
  }
  return totals
}
export type CashierStudent = { student: Student; lines: OpenLine[]; savings: number; missing: MissingType[] }

const MAX_TOTAL = 1e13

/** The shape of a payment; the server checks each line against the current rows (cashier.ts). */
export function parsePay(value: unknown): PayInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const studentId = parseId(input.studentId)
  if (studentId === null) return invalid('Pilih siswa.')
  const methodId = parseId(input.methodId)
  if (methodId === null) return invalid('Pilih metode pembayaran.')
  const date = input.date === undefined || input.date === null || input.date === '' ? null : dateValue(input.date)
  if (date === null && input.date !== undefined && input.date !== null && input.date !== '') return invalid('Tanggal tidak valid.')
  const note = text(input.note, 300, true)
  if (note === null) return invalid('Catatan paling banyak 300 karakter.')
  if (!Array.isArray(input.lines) || input.lines.length === 0) return invalid('Pilih minimal satu tagihan.')
  if (input.lines.length > 200) return invalid('Terlalu banyak baris dalam satu transaksi.')
  const lines: PayLineInput[] = []
  for (const entry of input.lines) {
    const row = asRecord(entry)
    const lineId = parseId(row?.lineId)
    const amount = row?.amount
    if (lineId === null || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > MAX_TOTAL) return invalid('Jumlah setiap baris harus bilangan bulat dan tidak nol.')
    if (lines.some(line => line.lineId === lineId)) return invalid('Satu baris tagihan hanya boleh muncul sekali.')
    lines.push({ lineId, amount })
  }
  return { studentId, methodId, date, note: note!, lines }
}

export function parseSavings(value: unknown): SavingsInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const studentId = parseId(input.studentId)
  if (studentId === null) return invalid('Pilih siswa.')
  const type = input.type === 'deposit' || input.type === 'withdrawal' ? input.type : null
  if (!type) return invalid('Pilih setor atau tarik.')
  const amount = amountValue(input.amount, 1)
  if (amount === null || amount > MAX_TOTAL) return invalid('Jumlah minimal Rp 1.', { amount: 'Jumlah minimal Rp 1.' })
  const methodId = parseId(input.methodId)
  if (methodId === null) return invalid('Pilih metode.')
  const date = input.date === undefined || input.date === null || input.date === '' ? null : dateValue(input.date)
  if (date === null && input.date !== undefined && input.date !== null && input.date !== '') return invalid('Tanggal tidak valid.')
  const note = text(input.note, 300, true)
  if (note === null) return invalid('Catatan paling banyak 300 karakter.')
  return { studentId, type, amount, methodId, date, note: note! }
}

// ---------- Scholarships (SPEC 7) ----------

export type ScholarshipCategory = { id: number; name: string; active: boolean; sort: number; /** Scholarships in it (any year). */ used: number }
export type Scholarship = {
  id: number; studentId: number; studentName: string; nis: string; className: string | null
  typeId: number; typeName: string; yearId: number; yearName: string; categoryId: number; categoryName: string
  /** Null on a one-time type: the scholarship covers its single line. */
  startMonth: number | null; endMonth: number | null; /** `Juli 2026 – Desember 2026`, or `Sekali bayar`. */ period: string; reducedTariff: number; basis: string; note: string
}
/** A scholarship of the year before that can be copied into a year: `sourceId` is its id; `tariff` the student's tariff without it there. */
export type ScholarshipCopyItem = { sourceId: number; studentName: string; nis: string; className: string; typeName: string; categoryName: string; startMonth: number | null; endMonth: number | null; reducedTariff: number; tariff: number }
/** `total`: every scholarship of the year before; `items`: those that can be copied. */
export type ScholarshipCopyPreview = { total: number; items: ScholarshipCopyItem[] }
/** `startMonth`/`endMonth` both null for a one-time type (both set for a monthly one; the server checks against the type). */
export type ScholarshipInput = { studentId: number; typeId: number; categoryId: number; startMonth: number | null; endMonth: number | null; reducedTariff: number; basis: string; note: string }
/** A line whose tariff a scholarship change sets, before and after; `overpaid` is what was paid above the new tariff. */
export type RetariffLine = { label: string; from: number; to: number; paid: number; overpaid: number }
export type ScholarshipPreview = { lines: RetariffLine[]; overpaid: number }
export type ScholarshipRecapRow = { categoryId: number; categoryName: string; scholarships: number; students: number; reduction: number }

/**
 * Whether a scholarship's months cover an invoice line's month (null = the line of a one-time type). A scholarship
 * without months (one-time type) covers that line; one with months covers the months in range, in school order.
 */
export function scholarshipCovers(range: { startMonth: number | null; endMonth: number | null }, month: number | null): boolean {
  if (range.startMonth === null || range.endMonth === null) return month === null
  return month !== null && schoolOrder(range.startMonth) <= schoolOrder(month) && schoolOrder(month) <= schoolOrder(range.endMonth)
}

/** A month from 1–12 or an Indonesian month name (`Juli`, `jul`), or null. */
export function monthValue(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 12 ? value : null
  if (typeof value !== 'string') return null
  const word = value.trim().toLowerCase()
  if (/^\d{1,2}$/.test(word)) return monthValue(Number(word))
  if (word.length < 3) return null
  const index = MONTH_NAMES.findIndex(name => name.toLowerCase().startsWith(word))
  return index > 0 ? index : null
}

export function parseCategory(value: unknown): { name: string; active: boolean; sort: number } | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const name = text(input.name, 60)
  if (!name) return invalid('Nama kategori wajib diisi (paling banyak 60 karakter).', { name: 'Nama kategori wajib diisi.' })
  const active = input.active === undefined ? true : input.active
  if (typeof active !== 'boolean') return invalid('Status aktif tidak valid.')
  const sort = input.sort === undefined ? 0 : input.sort
  if (typeof sort !== 'number' || !Number.isInteger(sort) || sort < 0 || sort > 999) return invalid('Urutan 0–999.', { sort: 'Urutan 0–999.' })
  return { name, active, sort }
}

export function parseScholarship(value: unknown): ScholarshipInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const studentId = parseId(input.studentId)
  if (studentId === null) errors.studentId = 'Pilih siswa.'
  const typeId = parseId(input.typeId)
  if (typeId === null) errors.typeId = 'Pilih jenis pembayaran.'
  const categoryId = parseId(input.categoryId)
  if (categoryId === null) errors.categoryId = 'Pilih kategori.'
  // No months at all is a one-time type's scholarship; whether that fits the type is checked against it on the server.
  const blank = (month: unknown) => month === undefined || month === null || (typeof month === 'string' && month.trim() === '')
  const noMonths = blank(input.startMonth) && blank(input.endMonth)
  const startMonth = noMonths ? null : monthValue(input.startMonth)
  const endMonth = noMonths ? null : monthValue(input.endMonth)
  if (!noMonths && startMonth === null) errors.startMonth = 'Bulan mulai tidak valid.'
  if (!noMonths && endMonth === null) errors.endMonth = 'Bulan akhir tidak valid.'
  if (startMonth !== null && endMonth !== null && schoolOrder(startMonth) > schoolOrder(endMonth)) errors.endMonth = 'Bulan akhir sebelum bulan mulai (tahun ajaran Juli–Juni).'
  const reducedTariff = amountValue(input.reducedTariff)
  if (reducedTariff === null) errors.reducedTariff = 'Tarif setelah beasiswa tidak valid.'
  const basis = text(input.basis ?? '', 200, true)
  if (basis === null) errors.basis = 'Dasar paling banyak 200 karakter.'
  const note = text(input.note ?? '', 300, true)
  if (note === null) errors.note = 'Catatan paling banyak 300 karakter.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { studentId: studentId!, typeId: typeId!, categoryId: categoryId!, startMonth, endMonth, reducedTariff: reducedTariff!, basis: basis!, note: note! }
}

// ---------- Reports and dashboard (SPEC 10) ----------

/** Money that moved through a cashier and a method on a day: payments (refunds out) and savings at the counter. */
export type CashRow = { cashierId: number | null; cashier: string; method: string; kind: 'cash' | 'transfer'; source: 'pembayaran' | 'tabungan'; count: number; in: number; out: number }
/** One payment or counter savings entry of the day, for the printed list (amount: money in, negative when paid out). */
export type CashItem = {
  source: 'pembayaran' | 'tabungan'; id: number; number: string; studentName: string; nis: string; method: string; kind: 'cash' | 'transfer'
  cashier: string; amount: number; voided: boolean; voidReason: string | null; what: string
}
export type DailyCash = { date: string; rows: CashRow[]; in: number; out: number; /** In number order; voided ones too. */ items: CashItem[] }
/** What a student owes on one payment type: the months (`Okt–Des`, null for a one-time type), how many lines, and how much. */
export type ArrearsItem = { typeName: string; months: string | null; count: number; amount: number; /** Part of a one-time line is paid. */ partial: boolean }
export type ArrearsStudent = {
  studentId: number; name: string; nis: string; className: string | null; classId: number | null; guardianPhone: string; lines: number; amount: number
  /** `SPP: Okt–Des; Uang Gedung`. */ detail: string; items: ArrearsItem[]
}
export type ArrearsClass = { classId: number | null; className: string; students: number; amount: number }
export type Arrears = { yearId: number | null; yearName: string; month: number; monthLabel: string; classes: ArrearsClass[]; students: ArrearsStudent[]; amount: number; uninvoiced: number }
/**
 * Where a balance is listed: a class of the active year, active students without one, then money not taken by
 * graduates, by leavers, and by archived students (any status).
 */
export type SavingsGroup = 'kelas' | 'tanpa' | 'lulus' | 'keluar' | 'arsip'
export type SavingsBalanceRow = {
  studentId: number; name: string; nis: string; className: string | null; balance: number; group: SavingsGroup; status: StudentStatus
  /** The `key` of its entry in `classes`. */
  groupKey: string
  /** The student's latest class and its year (`9B 2024/2025`), for those outside the active year's classes. */
  lastClass: string | null
}
export type SavingsBalanceClass = { key: string; classId: number | null; className: string; group: SavingsGroup; students: number; balance: number }
export type SavingsBalances = { classes: SavingsBalanceClass[]; students: SavingsBalanceRow[]; balance: number }
/** `cashToday`: net cash received today (payments and savings), the kasir's own; what Laporan's handover card says to hand over. */
export type Dashboard = { today: string; cashToday: number; incomeToday: number; incomeMonth: number; transactionsToday: number; arrears: number; arrearsMonthLabel: string; savings: number; pendingRequests: number; uninvoiced: number
  /** Bendahara only (zero for a kasir): overpaid lines of invoices not cancelled, students not archived. */
  overpaid: { students: number; amount: number }
  /** Bendahara only, from January of the active year on (registration for the next year starts then); else null. */
  nextYear: NextYearStatus | null
  /** Bendahara only, until the active year has classes, types and students and a first payment is recorded: the "Mulai pakai aplikasi" steps. Else null. */
  setup: SetupStatus | null
}
/**
 * Onboarding (SPEC 13): the wizard's and the remaining-steps card's facts. `year` is the active year (`id` null: no year
 * yet); `profile` is true once the school's name is not the default; `resettable` says whether a reset is allowed now.
 */
export type SetupStatus = {
  done: boolean; demo: DemoState; hidden: boolean; resettable: boolean; profile: boolean
  year: NextYearStatus; transferMethods: number; cashiers: number; transactions: number
}
/** "Persiapan tahun ajaran": the active year, how far the next one is, and what each step would do. */
export type Preparation = {
  active: { id: number; name: string } | null
  next: NextYearStatus | null
  /** The active year's classes: active students, those still without a class next year, and the suggested target. */
  classes: { id: number; name: string; grade: number; students: number; waiting: number; suggestedToId: number | null }[]
  /** The next year's classes. */
  targets: { id: number; name: string; grade: number }[]
  /** What generating every active type of the next year would make; null before the year exists. */
  generation: YearGeneration | null
  /** Scholarships on the next year's types. */
  scholarships: number
  /** The active year's scholarships, and how many of them "Salin beasiswa" would copy into the next year now. */
  scholarshipsToCopy: { total: number; copyable: number }
  /** Payment types of the active year (something to copy). */
  activeTypes: number
}
/** How far the next academic year is prepared. `id` null: not created yet. `late`: the active year has already ended. */
export type NextYearStatus = { id: number | null; name: string; classes: number; types: number; students: number; uninvoiced: number; late: boolean }

// ---------- Guardian portal (SPEC 9) ----------

export type Guardian = { userId: number; username: string; active: boolean }
export type RequestStatus = 'menunggu' | 'disetujui' | 'ditolak' | 'dibatalkan'
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { menunggu: 'Menunggu verifikasi', disetujui: 'Disetujui', ditolak: 'Ditolak', dibatalkan: 'Dibatalkan' }
export type RequestLine = { lineId: number; typeName: string; yearName: string; label: string; amount: number; /** What is left on the line now. */ remaining: number }
export type PaymentRequest = {
  id: number; studentId: number; studentName: string; nis: string; className: string | null; guardian: string | null
  methodName: string; total: number; note: string; status: RequestStatus; createdAt: string
  decidedBy: string | null; decidedAt: string | null; rejectReason: string | null
  proofType: string; transaction: { id: number; number: string; token: string; voided: boolean } | null; lines: RequestLine[]
}
export type RequestRow = Omit<PaymentRequest, 'lines' | 'note' | 'decidedBy' | 'decidedAt' | 'rejectReason' | 'proofType' | 'transaction'>
/** A linked student as the guardian sees them on the portal's first page. */
/** `due`: what is left on lines due by today (the amount to pay now); `remaining`: what is left for the whole year. */
export type GuardianChild = { student: Student; due: number; remaining: number; savings: number; pending: number }
export type GuardianStudent = {
  student: Student; invoices: Invoice[]; savings: { balance: number; entries: SavingsEntry[] }
  receipts: { number: string; token: string; date: string; total: number; methodName: string; voided: boolean }[]
  /** Lines in a pending request cannot go into another one. */ pendingLines: number[]
  methods: { id: number; name: string }[]; bankAccounts: string
}
export type TransferInput = { studentId: number; methodId: number; note: string; lineIds: number[] }

export function parseTransfer(value: unknown): TransferInput | SchoolpayError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const studentId = parseId(input.studentId)
  if (studentId === null) return invalid('Siswa tidak valid.')
  const methodId = parseId(input.methodId)
  if (methodId === null) return invalid('Pilih rekening tujuan transfer.')
  const note = text(input.note ?? '', 300, true)
  if (note === null) return invalid('Catatan paling banyak 300 karakter.')
  const ids = Array.isArray(input.lineIds) ? input.lineIds.map(parseId) : []
  if (ids.length === 0 || ids.length > 60 || ids.some(id => id === null)) return invalid('Pilih tagihan yang dibayar.')
  if (new Set(ids).size !== ids.length) return invalid('Ada tagihan yang dipilih dua kali.')
  return { studentId, methodId, note, lineIds: ids as number[] }
}
