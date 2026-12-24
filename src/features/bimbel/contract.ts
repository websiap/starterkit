// Shared by routes, server code and the browser: types and input parsing. No React, Hono, or database imports.
import type { FeeDiscount, Plan } from './periods'

export type BimbelRole = 'pusat' | 'cabang' | 'guru'
export type Level = 'TK' | 'SD' | 'SMP' | 'SMA'
export const LEVELS: Level[] = ['TK', 'SD', 'SMP', 'SMA']

/** What the browser learns about the signed-in account. It only hides menu entries; every RPC resolves the actor again. */
export type Me = {
  role: BimbelRole | null
  branchId: number | null
  teacherId: number | null
  /** Branches the actor may pick from: all for pusat, the own one for cabang, those taught at for guru. */
  branches: { id: number; code: string; name: string; active: boolean }[]
  /** Transfers are verified, or one still waits: the menu shows the page `Transfer`. */
  transfers: boolean
}

/** The error shape every server function returns; `reply()` in http.ts turns it into a JSON error. */
export type BimbelError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429; /** Field messages of a 400 for a form. */ errors?: Record<string, string> }

export const isError = (value: unknown): value is BimbelError =>
  !!value && typeof value === 'object' && 'error' in value && 'status' in value

export const forbidden: BimbelError = { error: 'Anda tidak punya akses ke halaman ini.', status: 403 }
export const notFound = (what = 'Data'): BimbelError => ({ error: `${what} tidak ditemukan.`, status: 404 })
export const invalid = (error: string, errors?: Record<string, string>): BimbelError => ({ error, status: 400, ...(errors ? { errors } : {}) })
export const conflict = (error: string): BimbelError => ({ error, status: 409 })

/** Level of a grade: 0 TK, 1–6 SD, 7–9 SMP, 10–12 SMA. */
export function levelOf(grade: number): Level {
  return grade === 0 ? 'TK' : grade <= 6 ? 'SD' : grade <= 9 ? 'SMP' : 'SMA'
}

/** The grades a level covers. */
export const GRADES: Record<Level, [number, number]> = { TK: [0, 0], SD: [1, 6], SMP: [7, 9], SMA: [10, 12] }

export function gradeLabel(grade: number): string {
  return grade === 0 ? 'TK' : `Kelas ${grade}`
}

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
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value
}

/** A phone number as digits with `0…` turned into `62…`, 9 to 15 digits, else null. */
export function phoneValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let digits = value.replace(/[\s().+-]/g, '')
  if (!/^\d+$/.test(digits)) return null
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
  return digits.length >= 9 && digits.length <= 15 ? digits : null
}

/** An integer within `[min, max]`, else null. Accepts a numeric string. */
export function intValue(value: unknown, min: number, max: number): number | null {
  const number = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= min && number <= max ? number : null
}

export const MONTH_NAMES = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

/** `10.00` from minutes after midnight. */
export function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}.${String(minutes % 60).padStart(2, '0')}`
}

export const rupiah = (amount: number) => `Rp ${amount.toLocaleString('id-ID')}`

// ---------- Branches and branch admin accounts (phase 1) ----------

export type BranchInput = { code: string; name: string; address: string; active?: boolean }
export type BranchSummary = {
  id: number; code: string; name: string; address: string; active: boolean
  staff: number; teachers: number; students: number
  /** True once an invoice or a receipt carries the code: it can no longer change. */
  codeLocked: boolean
}

export function parseBranch(value: unknown, partial = false): BranchInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : ''
  const name = text(input.name, 100)
  const address = text(input.address, 300, true)
  if (!partial && !/^[A-Z0-9]{2,12}$/.test(code)) return invalid('Kode cabang 2–12 huruf besar atau angka.')
  if (partial && code && !/^[A-Z0-9]{2,12}$/.test(code)) return invalid('Kode cabang 2–12 huruf besar atau angka.')
  if (!name) return invalid('Nama cabang wajib diisi (paling banyak 100 karakter).')
  if (address === null) return invalid('Alamat paling banyak 300 karakter.')
  if ('active' in input && typeof input.active !== 'boolean') return invalid('Status cabang tidak valid.')
  return { code, name, address, ...(typeof input.active === 'boolean' ? { active: input.active } : {}) }
}

export type StaffMember = { userId: number; username: string; active: boolean; branchId: number; branchName: string; createdAt: string }
export type StaffInput = { username: string; password: string; branchId: number }

export type AuditRow = { id: number; at: string; username: string; branchId: number | null; branchName: string | null; action: string; detail: Record<string, unknown> }

// ---------- Students (phase 2) ----------

export type StudentStatus = 'aktif' | 'cuti' | 'keluar'
export const STUDENT_STATUSES: StudentStatus[] = ['aktif', 'cuti', 'keluar']

export type Student = {
  id: number; branchId: number; branchName: string
  name: string; birthPlace: string; birthDate: string; address: string
  parentName: string; parentPhone: string
  grade: number; level: Level
  teacherId: number | null; teacherName: string | null
  status: StudentStatus; archived: boolean; registeredOn: string; createdAt: string
  /** Active programs with an open leave: all of them while the student is `cuti`. */
  pausedPrograms: number
}

export type StudentInput = { name: string; birthPlace: string; birthDate: string; address: string; parentName: string; parentPhone: string; grade: number }

/** All required fields of a student, with a message per field that is missing or wrong. */
export function parseStudent(value: unknown): StudentInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 100)
  if (!name) errors.name = 'Nama wajib diisi (paling banyak 100 karakter).'
  const birthDate = dateValue(input.birthDate)
  if (!birthDate) errors.birthDate = 'Tanggal lahir wajib diisi (YYYY-MM-DD).'
  const parentName = text(input.parentName, 100)
  if (!parentName) errors.parentName = 'Nama orang tua wajib diisi.'
  const parentPhone = phoneValue(input.parentPhone)
  if (!parentPhone) errors.parentPhone = 'Nomor HP orang tua wajib diisi (9–15 angka).'
  const grade = intValue(input.grade, 0, 12)
  if (grade === null) errors.grade = 'Pilih kelas (TK atau 1–12).'
  const birthPlace = text(input.birthPlace, 100, true)
  if (birthPlace === null) errors.birthPlace = 'Tempat lahir paling banyak 100 karakter.'
  const address = text(input.address, 300, true)
  if (address === null) errors.address = 'Alamat paling banyak 300 karakter.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { name: name!, birthPlace: birthPlace!, birthDate: birthDate!, address: address!, parentName: parentName!, parentPhone: parentPhone!, grade: grade! }
}

/** Registering a student: `invoices` and `receipt` come from the program picked with it, if any. */
export type Registered = Omit<StudentChange, 'issued'> & Pick<EnrollResult, 'invoices' | 'receipt'>
export type StudentChange = { student: Student; /** Invoices issued at once on the return from a leave. */ issued: number; /** What the server changed on the side (a teacher removed, invoices voided). */ notices: string[] }
/** One student the admin may pick for the yearly promotion. `nextGrade` is null for grade 12, who graduates. */
export type PromotionStudent = { id: number; name: string; grade: number; level: Level; nextGrade: number | null; teacherName: string | null; losesTeacher: boolean }
export type PromotionPreview = { schoolYear: string; students: PromotionStudent[]; onLeave: number; alreadyPromoted: number }
export type PromotionResult = { schoolYear: string; promoted: number; graduated: number; unassigned: number; skipped: { studentId: number; name: string; message: string }[]; /** Graduates who still owe sessions. */ debts: { studentId: number; name: string; debt: number }[] }
export type ImportResult = { created: number }

/** A grade typed in a spreadsheet cell: `TK`, `0`, `3`, `Kelas 3`, `kelas 10`, `SMP 8` is not accepted (a grade is a number). */
export function gradeCell(value: string): number | null {
  const cell = value.trim().toLowerCase().replace(/^kelas\s*/, '')
  if (cell === 'tk') return 0
  return /^\d{1,2}$/.test(cell) ? intValue(cell, 0, 12) : null
}

/** A date typed in a cell: `2015-03-27` or `27/03/2015` (also `-` or `.`), else null. */
export function dateCell(value: string): string | null {
  const cell = value.trim()
  const day = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(cell)
  return dateValue(day ? `${day[3]}-${day[2]!.padStart(2, '0')}-${day[1]!.padStart(2, '0')}` : cell)
}

export type ImportIssueRow = { row: number; field?: string; message: string }

/** Checks pasted student rows (field id → cell text). Returns the parsed inputs, or an issue per bad cell. */
export function parseStudentRows(records: unknown): { rows: StudentInput[] } | { issues: ImportIssueRow[] } | BimbelError {
  if (!Array.isArray(records) || records.length === 0) return invalid('Tidak ada baris untuk diimpor.')
  if (records.length > 1000) return invalid('Paling banyak 1000 baris sekali impor.')
  const rows: StudentInput[] = []
  const issues: ImportIssueRow[] = []
  records.forEach((record, row) => {
    const cells = asRecord(record) ?? {}
    const cell = (key: string) => typeof cells[key] === 'string' ? (cells[key] as string) : ''
    const grade = gradeCell(cell('grade'))
    const birthDate = dateCell(cell('birthDate'))
    const result = parseStudent({ ...cells, grade, birthDate })
    if (isError(result)) {
      for (const [field, message] of Object.entries(result.errors ?? { name: result.error })) issues.push({ row, field, message })
    } else rows.push(result)
  })
  return issues.length ? { issues } : { rows }
}

/** Settings the browser needs to fill forms and draw the schedule. Not secrets. */
export type Defaults = { businessName: string; teacherQuota: number; weekdays: number[]; timezone: string; today: string; autoBilling: boolean; billingDay: number; /** Prorated and instalment amounts are multiples of it. */ rounding: number; /** A transfer waits until it was found on the bank statement. */ verifyTransfers: boolean; /** Sending a bill gives it a code (transfer requests); only with verification. */ uniqueCode: boolean; /** The account to transfer to, for messages. */ transferInfo: string }

// ---------- Teachers and assignment (phase 3) ----------

export type Teacher = {
  id: number; userId: number | null; username: string | null
  name: string; phone: string; employeeNo: string | null; birthDate: string | null; address: string
  active: boolean; levels: Level[]; branches: { id: number; name: string }[]
  /** Active, non-archived students now (all branches) and the quota they count against. */
  students: number; quota: number
}
export type TeacherInput = { name: string; phone: string; employeeNo: string | null; birthDate: string | null; address: string; levels: Level[]; branchIds: number[] }
export type TeacherStudent = { id: number; name: string; grade: number; level: Level; status: StudentStatus; branchId: number; branchName: string }
export type TeacherDetail = Teacher & { studentList: TeacherStudent[] }

export function parseTeacher(value: unknown, withBranches: boolean): TeacherInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 100)
  if (!name) errors.name = 'Nama guru wajib diisi (paling banyak 100 karakter).'
  const phoneRaw = typeof input.phone === 'string' ? input.phone.trim() : ''
  const phone = phoneRaw ? phoneValue(phoneRaw) : ''
  if (phone === null) errors.phone = 'Nomor HP 9–15 angka.'
  const employeeRaw = typeof input.employeeNo === 'string' ? input.employeeNo.trim() : ''
  if (employeeRaw.length > 40) errors.employeeNo = 'Nomor induk paling banyak 40 karakter.'
  const birthRaw = typeof input.birthDate === 'string' ? input.birthDate.trim() : ''
  const birthDate = birthRaw ? dateValue(birthRaw) : null
  if (birthRaw && !birthDate) errors.birthDate = 'Tanggal lahir tidak valid (YYYY-MM-DD).'
  const address = text(input.address, 300, true)
  if (address === null) errors.address = 'Alamat paling banyak 300 karakter.'
  const levels = Array.isArray(input.levels) ? [...new Set(input.levels)] : []
  if (!levels.length || !levels.every((level): level is Level => LEVELS.includes(level as Level))) errors.levels = 'Pilih minimal satu jenjang yang diajar.'
  const branchIds = Array.isArray(input.branchIds) ? [...new Set(input.branchIds.map(parseId))] : []
  if (withBranches && (!branchIds.length || branchIds.includes(null))) errors.branchIds = 'Pilih minimal satu cabang tempat mengajar.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { name: name!, phone: phone as string, employeeNo: employeeRaw || null, birthDate, address: address!, levels: levels as Level[], branchIds: branchIds as number[] }
}

/** Pasted teacher rows: `levels` is a list such as "SD, SMP" (also `SMA/SMK`). */
export function parseTeacherRows(records: unknown): { rows: TeacherInput[] } | { issues: ImportIssueRow[] } | BimbelError {
  if (!Array.isArray(records) || records.length === 0) return invalid('Tidak ada baris untuk diimpor.')
  if (records.length > 1000) return invalid('Paling banyak 1000 baris sekali impor.')
  const rows: TeacherInput[] = []
  const issues: ImportIssueRow[] = []
  const seen = new Set<string>()
  records.forEach((record, row) => {
    const cells = asRecord(record) ?? {}
    const cell = (key: string) => typeof cells[key] === 'string' ? (cells[key] as string) : ''
    const levels = cell('levels').toUpperCase().split(/[\s,;/]+/).map(item => item === 'SMK' ? 'SMA' : item).filter(Boolean)
    const result = parseTeacher({ ...cells, levels, birthDate: cell('birthDate') ? dateCell(cell('birthDate')) ?? 'x' : '', branchIds: [1] }, true)
    if (isError(result)) {
      for (const [field, message] of Object.entries(result.errors ?? { name: result.error })) if (field !== 'branchIds') issues.push({ row, field, message })
      return
    }
    const key = result.employeeNo?.toLowerCase()
    if (key && seen.has(key)) issues.push({ row, field: 'employeeNo', message: 'Nomor induk dobel di data yang ditempel.' })
    if (key) seen.add(key)
    rows.push(result)
  })
  return issues.length ? { issues } : { rows }
}

export type AssignResult = { assigned: number; failed: { studentId: number; name: string; message: string }[] }
export type AutoProposal = {
  items: { studentId: number; studentName: string; level: Level; teacherId: number; teacherName: string }[]
  skipped: { studentId: number; studentName: string; level: Level; message: string }[]
}
export type MyStudent = { id: number; name: string; grade: number; level: Level; status: StudentStatus; branchName: string }

/** A row of the student list, as the pages use it. */
export type ListedStudent = Student

// ---------- Schedule (phase 4) ----------

export const DAY_START = 6 * 60
export const DAY_END = 22 * 60

export type Session = {
  id: number; branchId: number; branchName: string
  teacherId: number; teacherName: string
  studentId: number | null; studentName: string | null
  weekday: number; startMin: number; endMin: number
}
export type SessionInput = { teacherId: number; studentId: number | null; weekday: number; startMin: number; endMin: number }

export function parseSession(value: unknown): SessionInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const teacherId = parseId(input.teacherId)
  if (teacherId === null) return invalid('Pilih guru.', { teacherId: 'Pilih guru.' })
  const studentId = input.studentId === null || input.studentId === undefined || input.studentId === '' ? null : parseId(input.studentId)
  if (input.studentId !== null && input.studentId !== undefined && input.studentId !== '' && studentId === null) return invalid('Siswa tidak valid.', { studentId: 'Siswa tidak valid.' })
  const weekday = intValue(input.weekday, 1, 7)
  if (weekday === null) return invalid('Pilih hari.', { weekday: 'Pilih hari.' })
  const startMin = intValue(input.startMin, 0, 1439)
  const endMin = intValue(input.endMin, 1, 1440)
  if (startMin === null || endMin === null) return invalid('Isi jam mulai dan selesai.', { startMin: 'Isi jam mulai dan selesai.' })
  if (startMin >= endMin) return invalid('Jam selesai harus setelah jam mulai.', { endMin: 'Jam selesai harus setelah jam mulai.' })
  if (startMin < DAY_START || endMin > DAY_END) return invalid(`Sesi hanya boleh antara ${clock(DAY_START)} dan ${clock(DAY_END)}.`, { startMin: `Sesi hanya boleh antara ${clock(DAY_START)} dan ${clock(DAY_END)}.` })
  return { teacherId, studentId, weekday, startMin, endMin }
}

/** Whether two slots overlap on one weekday. Touching ends do not. */
export const overlaps = (a: { startMin: number; endMin: number }, b: { startMin: number; endMin: number }) => a.startMin < b.endMin && b.startMin < a.endMin

// ---------- Programs, fee items and prices ----------

export type FeePrice = { id: number; gradeMin: number; gradeMax: number; amount: number; /** First day of a month. */ validFrom: string; /** An enrollment copied its amount: it can no longer change. */ used: boolean }
export type FeeItem = Plan & { id: number; programId: number; name: string; category: string; required: boolean; active: boolean; /** An enrollment has it: its plan can no longer change. */ used: boolean; prices: FeePrice[] }
export type Program = { id: number; name: string; branchId: number | null; branchName: string | null; active: boolean; /** Active enrollments within the actor's reach. */ students: number; items: FeeItem[] }

/** A fee nobody can bill yet: no price covers the student's grade. */
export type Unpriced = { studentName: string; feeName: string; feeItemId: number; grade: number }
export type ProgramList = { items: Program[]; /** The active ones, to pick from. */ discounts: Discount[]; /** Only for the central admin, who sets prices. */ unpriced: Unpriced[] }

export type ProgramInput = { name: string; branchId: number | null; active: boolean }
export type PriceInput = { gradeMin: number; gradeMax: number; amount: number; validFrom: string }
export type FeeItemInput = { name: string; category: string; plan: Plan; required: boolean; active: boolean }

const MAX_MONEY = 1_000_000_000
const flag = (value: unknown, fallback: boolean) => value === undefined ? fallback : typeof value === 'boolean' ? value : null

export function parseProgram(value: unknown): ProgramInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const name = text(input.name, 100)
  if (!name) return invalid('Nama program wajib diisi (paling banyak 100 karakter).', { name: 'Nama program wajib diisi.' })
  const all = input.branchId === undefined || input.branchId === null || input.branchId === ''
  const branchId = all ? null : parseId(input.branchId)
  if (!all && branchId === null) return invalid('Cabang tidak valid.', { branchId: 'Cabang tidak valid.' })
  const active = flag(input.active, true)
  if (active === null) return invalid('Status program tidak valid.')
  return { name, branchId, active }
}

/** A plan type with its parameters, only the known ones and in a fixed order. */
export function parsePlan(planType: unknown, value: unknown): Plan | BimbelError {
  const params = asRecord(value) ?? {}
  const fail = (field: string, message: string) => invalid(message, { [field]: message })
  if (planType === 'one_time') return { planType, params: {} }
  if (planType === 'credit') {
    const sessions = intValue(params.sessions, 1, 200)
    if (sessions === null) return fail('sessions', 'Jumlah sesi harus 1 sampai 200.')
    const endless = params.expiresDays === undefined || params.expiresDays === null
    const expiresDays = endless ? null : intValue(params.expiresDays, 1, 3650)
    if (!endless && expiresDays === null) return fail('expiresDays', 'Masa berlaku harus 1 sampai 3650 hari, atau kosong untuk tanpa batas.')
    return { planType, params: { sessions, expiresDays, absentUses: params.absentUses === true } }
  }
  if (planType === 'usage') {
    const dueAfterDays = intValue(params.dueAfterDays, 0, 60)
    if (dueAfterDays === null) return fail('dueAfterDays', 'Jatuh tempo harus 0 sampai 60 hari setelah terbit.')
    return { planType, params: { absentCounts: params.absentCounts === true, dueAfterDays } }
  }
  if (planType !== 'recurring' && planType !== 'installment') return fail('planType', 'Pilih jenis tagihan.')
  const interval = intValue(params.interval ?? 1, 1, 12)
  if (interval === null || ![1, 3, 6, 12].includes(interval)) return fail('interval', 'Jarak tagihan harus 1, 3, 6, atau 12 bulan.')
  const onStart = params.dueDay === undefined || params.dueDay === null
  const dueDay = onStart ? null : intValue(params.dueDay, 1, 31)
  if (!onStart && dueDay === null) return fail('dueDay', 'Tanggal jatuh tempo harus 1 sampai 31.')
  if (planType === 'recurring') {
    const endless = params.periods === undefined || params.periods === null
    const periods = endless ? null : intValue(params.periods, 1, 120)
    if (!endless && periods === null) return fail('periods', 'Jumlah periode harus 1 sampai 120, atau kosong untuk tanpa batas.')
    return { planType, params: { interval, periods, dueDay, prorate: params.prorate === true } }
  }
  const dp = intValue(params.dp ?? 0, 0, MAX_MONEY)
  if (dp === null) return fail('dp', 'DP harus Rp 0 atau lebih.')
  const count = intValue(params.count, 1, 60)
  if (count === null) return fail('count', 'Jumlah cicilan harus 1 sampai 60.')
  return { planType, params: { dp, count, interval, dueDay } }
}

export function parseFeeItem(value: unknown): FeeItemInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const name = text(input.name, 100)
  if (!name) errors.name = 'Nama komponen wajib diisi (paling banyak 100 karakter).'
  const category = text(input.category, 60)
  if (!category) errors.category = 'Kategori wajib diisi (paling banyak 60 karakter).'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  const plan = parsePlan(input.planType, input.params)
  if (isError(plan)) return plan
  const required = flag(input.required, true)
  const active = flag(input.active, true)
  if (required === null || active === null) return invalid('Status komponen tidak valid.')
  return { name: name!, category: category!, plan, required, active }
}

export function parsePrice(value: unknown): PriceInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const gradeMin = intValue(input.gradeMin, 0, 12)
  const gradeMax = intValue(input.gradeMax, 0, 12)
  if (gradeMin === null || gradeMax === null || gradeMin > gradeMax) errors.gradeMin = 'Rentang kelas harus dari yang kecil ke besar (TK sampai 12).'
  const amount = intValue(input.amount, 0, MAX_MONEY)
  if (amount === null) errors.amount = 'Harga harus Rp 0 atau lebih.'
  const validFrom = dateValue(input.validFrom)
  if (!validFrom?.endsWith('-01')) errors.validFrom = 'Berlaku mulai harus tanggal 1 sebuah bulan.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { gradeMin: gradeMin!, gradeMax: gradeMax!, amount: amount!, validFrom: validFrom! }
}

/** `Kelas 4–6`, `TK–3`, `Semua kelas`. */
export function gradeRange(min: number, max: number): string {
  return min === max ? gradeLabel(min) : min === 0 && max === 12 ? 'Semua kelas' : `${gradeLabel(min)}–${max}`
}

// ---------- Discounts ----------

/** A discount as the central admin defines it. Attaching one copies its name, kind and value. */
export type Discount = { id: number; name: string } & Pick<FeeDiscount, 'kind' | 'value'>
/** `students`: with an active enrollment that has it now or later. */
export type DiscountRow = Discount & { active: boolean; students: number }
export type DiscountInput = Omit<DiscountRow, 'id' | 'students'>
/** A discount on an enrollment fee. */
export type AttachedDiscount = FeeDiscount & { id: number; discountId: number; name: string }

/** `10%` or `Rp 50.000`. */
export const discountText = ({ kind, value }: Pick<FeeDiscount, 'kind' | 'value'>) => kind === 'percent' ? `${value}%` : rupiah(value)

export function parseDiscount(value: unknown): DiscountInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const fail = (field: string, message: string) => invalid(message, { [field]: message })
  const name = text(input.name, 100)
  if (!name) return fail('name', 'Nama diskon wajib diisi (paling banyak 100 karakter).')
  const kind = input.kind === 'percent' || input.kind === 'fixed' ? input.kind : null
  if (!kind) return fail('kind', 'Pilih persen atau nominal tetap.')
  const size = intValue(input.value, 1, kind === 'percent' ? 100 : MAX_MONEY)
  if (size === null) return fail('value', kind === 'percent' ? 'Persen harus 1 sampai 100.' : 'Nominal minimal Rp 1.')
  const active = flag(input.active, true)
  if (active === null) return invalid('Status diskon tidak valid.')
  return { name, kind, value: size, active }
}

/** `{ discountId, from, to }`: the months it is valid in; without `to` it has no end. */
export function parseAttach(value: unknown): { discountId: number; from: string; to: string | null } | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const fail = (field: string, message: string) => invalid(message, { [field]: message })
  const discountId = parseId(input.discountId)
  if (discountId === null) return fail('discountId', 'Pilih diskon.')
  const from = monthValue(input.from)
  if (!from) return fail('from', 'Bulan pertama wajib diisi.')
  const open = input.to === undefined || input.to === null || input.to === ''
  const to = open ? null : monthValue(input.to)
  if (!open && !to) return fail('to', 'Bulan terakhir tidak valid.')
  if (to && to < from) return fail('to', 'Bulan terakhir tidak boleh sebelum bulan pertama.')
  return { discountId, from, to }
}

// ---------- Enrollments ----------

export type EnrollmentStatus = 'aktif' | 'selesai' | 'berhenti'
export const ENROLLMENT_LABEL: Record<EnrollmentStatus, string> = { aktif: 'Aktif', selesai: 'Selesai', berhenti: 'Berhenti' }

/** A fee with the plan and price copied at enrollment. From month `nextFrom` on, it costs `nextAmount`. */
export type EnrollmentFee = Plan & { id: number; feeItemId: number; name: string; amount: number | null; nextAmount: number | null; nextFrom: string | null; waived: boolean; discounts: AttachedDiscount[]; /** Keys of the periods an invoice line holds. */ held: string[] }
export type Enrollment = { id: number; programId: number; programName: string; startOn: string; endOn: string | null; status: EnrollmentStatus; /** Oldest first; an open one is last. */ pauses: EnrollmentPause[]; fees: EnrollmentFee[]; pack: Pack | null; /** Its paid packages, newest first. */ lots: SessionLot[]; /** The day of the oldest owed lesson. */ debtSince: string | null; /** Visits no invoice bills yet, null when it has no fee per visit. */ openVisits: number | null }
/** A leave: `toOn` is its last day, null while it lasts. */
export type EnrollmentPause = { fromOn: string; toOn: string | null }
export const openPauseOf = (enrollment: Pick<Enrollment, 'pauses'>) => enrollment.pauses.find(pause => pause.toOn === null) ?? null
export type ResumeResult = { /** Invoices issued at once. */ issued: number }

export type PayMethod = 'tunai' | 'transfer'
/** `items`: the optional fee items chosen; required ones always come along. `discounts` last from the start month on. */
export type EnrollInput = { programId: number; startOn: string; items: number[]; discounts: { itemId: number; discountId: number }[]; discount: number; payNow: boolean; method: PayMethod }

/** Whole months from month `a` to month `b` (`YYYY-MM…`). */
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7))

export function parseEnroll(value: unknown, today: string): EnrollInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const fail = (field: string, message: string) => invalid(message, { [field]: message })
  const programId = parseId(input.programId)
  if (programId === null) return fail('programId', 'Pilih program.')
  const startOn = input.startOn === undefined || input.startOn === '' ? today : dateValue(input.startOn)
  if (!startOn) return fail('startOn', 'Tanggal mulai tidak valid.')
  if (Math.abs(monthsBetween(today, startOn)) > 12) return fail('startOn', 'Tanggal mulai paling jauh 12 bulan dari hari ini.')
  const items = input.items === undefined ? [] : Array.isArray(input.items) ? input.items.map(parseId) : [null]
  if (items.includes(null)) return fail('items', 'Komponen biaya tidak valid.')
  const discount = input.discount === undefined || input.discount === null || input.discount === '' ? 0 : intValue(input.discount, 0, MAX_MONEY)
  if (discount === null) return fail('discount', 'Diskon harus Rp 0 atau lebih.')
  const discounts: EnrollInput['discounts'] = []
  for (const item of input.discounts === undefined ? [] : Array.isArray(input.discounts) ? input.discounts : [null]) {
    const row = asRecord(item)
    const [itemId, discountId] = [parseId(row?.itemId), parseId(row?.discountId)]
    if (itemId === null || discountId === null) return fail('discounts', 'Diskon tidak valid.')
    if (discounts.some(other => other.itemId === itemId && other.discountId === discountId)) return fail('discounts', 'Diskon ini sudah terpasang di bulan yang sama.')
    discounts.push({ itemId, discountId })
  }
  const payNow = flag(input.payNow, false)
  const method = input.method === undefined ? 'tunai' : input.method === 'tunai' || input.method === 'transfer' ? input.method : null
  if (payNow === null || method === null) return fail('method', 'Pilih tunai atau transfer.')
  return { programId, startOn, items: items as number[], discounts, discount, payNow, method }
}

export type EnrollResult = { id: number; invoices: number; /** With `payNow`, when something was due upfront. */ receipt: ReceiptSummary | null; notices: string[] }

/** `voided`: invoices voided with the end. `kept`: numbers of invoices that stay, because something was paid or they hold other fees too. */
/** `debt`: owed sessions nobody decided on. `billed`: the invoice for the owed sessions, when that was chosen. */
export type StopResult = { voided: number; kept: string[]; debt: number; billed: RefillResult | null }
export const stopNotices = ({ voided, kept, debt, billed }: StopResult): string[] => [
  ...(voided ? [`${voided} tagihan yang belum dibayar dibatalkan.`] : []),
  ...(kept.length ? [`Tagihan yang tetap harus dibayar: ${kept.join(', ')}.`] : []),
  ...(billed?.owed ? [`Hutang sesi ditagih di ${billed.number}.`] : []),
  ...(debt ? [debtNotice(debt)] : []),
]

/** An enrollment whose copied price differs from the price list for the student's grade, in the month asked for. */
export type PriceOffer = { feeId: number; studentId: number; studentName: string; grade: number; branchName: string; programName: string; feeName: string; oldAmount: number; newAmount: number }
export type PriceOffers = { month: string; items: PriceOffer[] }

export const monthValue = (value: unknown): string | null => typeof value === 'string' && /^2\d{3}-(0[1-9]|1[0-2])$/.test(value) ? value : null

// ---------- Invoices ----------

export type InvoiceStatus = 'belum_bayar' | 'sebagian' | 'lunas' | 'batal'
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { belum_bayar: 'Belum bayar', sebagian: 'Sebagian', lunas: 'Lunas', batal: 'Batal' }

/** `amount` is what the line asks for, after `discount`. `feeId` and `key` (its period) are null on a late fee. */
export type InvoiceLine = { id: number; feeId: number | null; key: string | null; description: string; category: string; amount: number; discount: number }
/** What an invoice is for, in one line. */
export const invoiceText = ({ lines }: { lines: { description: string }[] }) => lines.map(line => line.description).join(', ')
export type Invoice = {
  id: number; number: string; branchId: number; branchName: string
  studentId: number; studentName: string; parentName: string; parentPhone: string
  issuedOn: string; dueOn: string; total: number; paid: number; owed: number; status: InvoiceStatus; voidReason: string | null; lines: InvoiceLine[]
  /** A transfer for it waits for verification. */
  waiting: boolean
}
/** `amount`: on an invoice, the part of the payment that went to it. */
export type InvoicePayment = { id: number; number: string; amount: number; paidOn: string; method: PayMethod; voided: boolean; voidReason: string | null; sentAt: string | null; recordedBy: string | null }
/** What was paid on a line, from the balance too, and what credit notes took off it. The rest is owed. */
export type InvoiceDetail = Omit<Invoice, 'lines'> & { lines: (InvoiceLine & { paid: number; credited: number; /** Of a session package. */ pack: { sessions: number; unused: number; used: number } | null })[]; payments: InvoicePayment[]; uses: BalanceUse[]; creditNotes: CreditNote[]; /** The invoice this late fee is for. */ lateOf: InvoiceRef | null; /** The late fee this invoice got; at most one, ever. */ lateFee: InvoiceRef | null }
type InvoiceRef = { id: number; number: string; voided: boolean }
/** `totals` cover the whole month, whatever the filter; voided invoices are left out. */
export type InvoiceList = { items: Invoice[]; total: number; totals: { billed: number; paid: number; owed: number } }
export type InvoiceRun = { created: number; existing: number; /** Students with a fee nobody priced yet. */ noPrice: string[] }
export type ArrearsRow = {
  studentId: number; studentName: string; branchName: string; parentName: string; parentPhone: string
  invoices: Pick<Invoice, 'id' | 'number' | 'dueOn' | 'owed' | 'lines' | 'waiting'>[]; owed: number; oldestDue: string
}
/** `billed` = `credited` + `paid` + what is left. */
export type ProgramReport = { month: string; items: { program: string; category: string; billed: number; credited: number; paid: number }[] }
/** `Saldo siswa`: what the business holds for one student. `changedOn`: the day of the last ledger row. */
export type StudentBalance = { studentId: number; studentName: string; branchName: string; balance: number; changedOn: string }

// ---------- Payments and receipts ----------

/** An amount for one invoice. */
export type InvoiceShare = { invoiceId: number; amount: number }
/** `excess`: what was received above the invoices, for the balance. */
export type PayInput = { payerName: string; paidOn: string; method: PayMethod; invoices: InvoiceShare[]; excess: number }

/** An amount of at least Rp 1, else null. */
export const moneyValue = (value: unknown) => intValue(value, 1, MAX_MONEY)

/** `[{ invoiceId, amount }]`, at most 24 and each invoice once. May be empty. */
export function parseShares(value: unknown): InvoiceShare[] | BimbelError {
  const raw = Array.isArray(value) ? value : []
  if (raw.length > 24) return invalid('Paling banyak 24 tagihan sekali simpan.')
  const shares: InvoiceShare[] = []
  for (const item of raw) {
    const row = asRecord(item)
    const invoiceId = parseId(row?.invoiceId)
    const amount = moneyValue(row?.amount)
    if (invoiceId === null || amount === null) return invalid('Nominal harus antara Rp 1 dan sisa tagihan.')
    if (shares.some(other => other.invoiceId === invoiceId)) return invalid('Satu tagihan hanya boleh muncul sekali dalam satu pembayaran.')
    shares.push({ invoiceId, amount })
  }
  return shares
}

/** Why the money received does not fit what is chosen, or null. The pay sheet and the server both ask. */
export function receivedProblem(chosen: number, received: number, toBalance: boolean): string | null {
  if (received < chosen) return `Uang yang diterima kurang ${rupiah(chosen - received)} dari nominal yang dibagi ke tagihan.`
  return received > chosen && !toBalance ? `Ada kelebihan ${rupiah(received - chosen)}. Centang "Simpan kelebihan ke saldo" atau ubah nominalnya.` : null
}

/** The day money came in: today when left out, never later. */
export function parsePaidOn(value: unknown, today: string): string | BimbelError {
  const paidOn = value === undefined ? today : dateValue(value)
  return !paidOn || paidOn > today ? invalid('Tanggal bayar tidak valid (tidak boleh di masa depan).') : paidOn
}

export function parsePayment(value: unknown, today: string): PayInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const payerName = text(input.payerName, 100, true)
  if (payerName === null) return invalid('Nama pembayar paling banyak 100 karakter.')
  const paidOn = parsePaidOn(input.paidOn, today)
  if (isError(paidOn)) return paidOn
  const method = input.method === 'transfer' || input.method === 'tunai' ? input.method : null
  if (!method) return invalid('Pilih tunai atau transfer.')
  const invoices = parseShares(input.invoices)
  if (isError(invoices)) return invoices
  const chosen = invoices.reduce((sum, { amount }) => sum + amount, 0)
  const received = input.received === undefined ? chosen : moneyValue(input.received)
  if (received === null) return invalid('Uang yang diterima harus lebih dari Rp 0.')
  const toBalance = input.toBalance === true
  if (!invoices.length && !(received > 0 && toBalance)) return invalid('Pilih minimal satu tagihan, atau simpan uangnya ke saldo.')
  const problem = receivedProblem(chosen, received, toBalance)
  if (problem) return invalid(problem)
  return { payerName, paidOn, method, invoices, excess: received - chosen }
}

/** `menunggu`: a transfer nobody has found on the bank statement yet. It has no receipt, and its invoices stay open. */
export type PaymentStatus = 'diterima' | 'menunggu' | 'ditolak'
/** What the browser needs right after a payment. `number` is null while a transfer waits: there is no receipt yet. */
export type ReceiptSummary = { id: number; number: string | null; amount: number }
/** A payment on the student card, waiting and rejected ones too. */
export type CardPayment = Omit<InvoicePayment, 'number'> & { number: string | null; status: PaymentStatus; rejectReason: string | null }

/** A transfer that waits. `surplus`: what its invoices no longer need, which goes to the balance on verification. */
export type Transfer = {
  id: number; studentId: number; studentName: string; grade: number; branchName: string
  payerName: string; paidOn: string; amount: number; recordedBy: string | null
  /** What each invoice it was meant for asks. Empty for a deposit. */
  invoices: string[]; surplus: number
  /** The code it was sent with, when it was found by its exact amount. `reopens`: rejecting it makes the code findable again. */
  code: number | null; reopens: boolean
}
/** Where the rupiah of a unique code go when the transfer is received. */
export type CodePolicy = 'pendapatan' | 'saldo'
/** The options of the dialog `Transfer & denda`. */
export type PaymentRules = { verifyTransfers: boolean; transferInfo: string; uniqueCode: boolean; uniqueCodePolicy: CodePolicy; autoApplyBalance: boolean; /** Rupiah per late invoice; 0 is off. */ lateFee: number; /** Days after the due date before it comes. */ graceDays: number }
/** `waiting`: transfers that still have to be verified, whatever the options say now. */
export type SavedRules = PaymentRules & { waiting: number }

/** `Kirim tagihan`: what the parent is asked to transfer. `code` is null when all 999 were taken; `reused`: it was sent before. */
export type SentBill = { id: number; amount: number; code: number | null; payable: number; expiresOn: string; reused: boolean }
/** The invoices of `Kirim tagihan`, each once. */
export function parseInvoiceIds(value: unknown): number[] | BimbelError {
  const raw = Array.isArray(value) ? value : []
  if (!raw.length) return invalid('Pilih minimal satu tagihan.')
  if (raw.length > 24) return invalid('Paling banyak 24 tagihan sekali kirim.')
  const ids = raw.map(parseId)
  return ids.every(id => id !== null) ? [...new Set(ids)].sort((a, b) => a - b) : invalid('Tagihan tidak valid.')
}
/** `kedaluwarsa` also covers one that nobody closed yet. `menunggu`: a transfer for it was recorded and waits. */
export type RequestStatus = 'terbuka' | 'menunggu' | 'terpakai' | 'batal' | 'kedaluwarsa'
/** A row of `Tagihan terkirim`. */
export type TransferRequest = Pick<Transfer, 'id' | 'studentId' | 'studentName' | 'grade' | 'branchName' | 'invoices' | 'code'> & { payable: number; sentOn: string; expiresOn: string; status: RequestStatus }
/** `Cari transfer`: the request that asks for exactly this amount. `waiting`: its transfer was recorded already. */
export type FoundRequest = Pick<TransferRequest, 'id' | 'studentId' | 'studentName' | 'grade' | 'branchName' | 'invoices' | 'code' | 'payable'> & { waiting: { paymentId: number; recordedBy: string | null } | null }

/** `leftAfter`: what the line still asked for right after this receipt. `installment`: "cicilan ke-n", null when it was paid at once. */
export type ReceiptLine = { description: string; amount: number; leftAfter: number; installment: number | null }

/** `cicilan ke-2, sisa Rp 50.000`; empty for a line paid at once. */
const partText = (line: ReceiptLine) => line.installment === null ? '' : `cicilan ke-${line.installment}, ${line.leftAfter ? `sisa ${rupiah(line.leftAfter)}` : 'lunas'}`

/** What a receipt covers, for every place that lists it: its lines, then money kept as balance and the rupiah of a code. */
export const receiptRows = ({ lines, saved, codeIncome }: Pick<ReceiptView, 'lines' | 'saved' | 'codeIncome'>): { description: string; detail: string; amount: number }[] => [
  ...lines.map(line => ({ description: line.description, detail: partText(line), amount: line.amount })),
  ...(saved ? [{ description: 'Disimpan sebagai saldo siswa', detail: '', amount: saved }] : []),
  ...(codeIncome ? [{ description: 'Kode unik transfer', detail: '', amount: codeIncome }] : []),
]

/** A receipt as the printable page and the public link show it. Internal ids are left out of the public one. */
export type ReceiptView = {
  number: string; businessName: string; footer: string; branchName: string; studentName: string
  amount: number; paidOn: string; method: PayMethod; payerName: string; recordedBy: string | null
  lines: ReceiptLine[]
  /** The part kept as the student's balance. */
  saved: number
  /** The part that was only the unique code, kept as income. */
  codeIncome: number
  /** What the invoices it paid still asked for right after it, lines it did not reach included. */
  leftAfter: number
  voided: boolean; voidReason: string | null
}
export type ReceiptDetail = ReceiptView & { id: number; token: string; sentAt: string | null; parentPhone: string; /** Lessons on a session package it paid: voiding it makes them a debt. */ used: number }
/** `Kartu siswa`: what a student takes part in, owes and paid. */
/**
 * Something an ended enrollment was already billed for, in an invoice that stands. `through` is the last month it covers,
 * null for a one-time fee or an instalment. `number` is null for a registration fee from before invoices existed.
 */
export type BilledBefore = { feeItemId: number; description: string; through: string | null; number: string | null }
/** `billed`: what enrolling the student again could bill a second time (SPEC 6.2). */
export type StudentCard = {
  student: Student; enrollments: Enrollment[]; invoices: Invoice[]; payments: CardPayment[]; billed: BilledBefore[]
  /** The active ones, to give to a fee. */
  discounts: Discount[]
  ledger: BalanceEntry[]; creditNotes: CreditNote[]
  /** Newest first. */
  lessons: CardLesson[]
}
export type AutoBillingSettings = { autoBilling: boolean; billingDay: number; nextRun: string | null }

// ---------- Balance and credit notes ----------

export type BalanceKind = 'lebih' | 'nota' | 'pakai' | 'kembali' | 'batal'
export const BALANCE_LABEL: Record<BalanceKind, string> = { lebih: 'Uang masuk', nota: 'Nota kredit', pakai: 'Dipakai', kembali: 'Dikembalikan', batal: 'Koreksi' }
/** A ledger row, with the balance after it. `undoable`: a use or a refund that still stands. */
/** `used`: lessons on a session package it paid. Undoing makes them a debt until the package is paid again. */
export type BalanceEntry = { id: number; date: string; kind: BalanceKind; delta: number; balance: number; note: string; undoable: boolean; used: number }
/** The newest row holds what is left. */
export const balanceIn = (ledger: BalanceEntry[]) => ledger[0]?.balance ?? 0
/** Balance used on an invoice. `automatic`: when the invoice was issued. */
export type BalanceUse = { id: number; date: string; amount: number; automatic: boolean; recordedBy: string | null; voided: boolean; used: number }
/** `toBalance`: the part that was paid already and went to the balance; the rest lowered what is owed. `sessions`: cancelled of a package. */
export type CreditNote = { id: number; invoiceId: number; lineId: number; number: string; description: string; amount: number; toBalance: number; sessions: number; reason: string; date: string; voided: boolean; voidReason: string | null }
export type CreditResult = { id: number; toBalance: number; sessions: number }
/** What the pay sheet asks for. */
export type OpenInvoices = { items: Invoice[]; balance: number; /** Transfers of the student that wait, so the money is not recorded twice. */ waiting: { payerName: string; amount: number }[] }

// ---------- Cash book (phase 6) ----------

export type CashType = 'masuk' | 'keluar'
/** `pendaftaran` is only on entries from before programs existed. */
export type CashSource = 'manual' | 'pembayaran' | 'pengembalian' | 'pendaftaran'
export type CashEntry = {
  id: number; branchId: number; branchName: string; date: string; type: CashType; category: string; amount: number; note: string
  source: CashSource; voided: boolean; recordedBy: string | null
  /** Whether the actor may edit or void it now (manual, not voided, and the month rule for a branch admin). */
  editable: boolean
}
export type CashInput = { date: string; type: CashType; category: string; amount: number; note: string }

export function parseCash(value: unknown): CashInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const errors: Record<string, string> = {}
  const date = dateValue(input.date)
  if (!date) errors.date = 'Tanggal wajib diisi.'
  const type = input.type === 'masuk' || input.type === 'keluar' ? input.type : null
  if (!type) errors.type = 'Pilih pemasukan atau pengeluaran.'
  const category = text(input.category, 60)
  if (!category) errors.category = 'Kategori wajib diisi (paling banyak 60 karakter).'
  const amount = intValue(input.amount, 1, 1_000_000_000_000)
  if (amount === null) errors.amount = 'Nominal harus lebih dari Rp 0.'
  const note = text(input.note, 300, true)
  if (note === null) errors.note = 'Catatan paling banyak 300 karakter.'
  if (Object.keys(errors).length) return invalid(Object.values(errors)[0]!, errors)
  return { date: date!, type: type!, category: category!, amount: amount!, note: note! }
}

export type CategoryTotal = { type: CashType; category: string; total: number; count: number }
export type CashReport = {
  year: number; month: number; branchId: number | null
  income: number; expense: number; net: number
  categories: CategoryTotal[]
  /** The central admin's overview: each branch's month, side by side. Empty for a branch admin. */
  branches: { branchId: number; name: string; income: number; expense: number; net: number }[]
}

// ---------- Attendance and kiosks (phase 7) ----------

export type AttendanceStatus = 'hadir' | 'izin' | 'sakit' | 'alpa'
export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', alpa: 'Alpa' }

export type ScanResult = { action: 'check_in' | 'check_out'; branchName: string; time: string; checkIn: string; checkOut: string | null }

export type DayRecord = { date: string; status: AttendanceStatus; checkIn: string | null; checkOut: string | null; method: 'qr' | 'manual'; note: string; branchName: string }
export type MyAttendance = { today: DayRecord | null; todayDate: string; month: string; totals: { hadir: number; izin: number; sakit: number; alpa: number; hours: number | null }; days: DayRecord[] }

/** One teacher's row in today's summary. */
export type TodayRow = {
  teacherId: number; name: string; status: AttendanceStatus | 'belum'; checkIn: string | null; checkOut: string | null
  /** Arrived, not left, and a session of theirs covers the current time. */
  teachingNow: boolean; scheduled: boolean; note: string
}
export type TodaySummary = { date: string; rows: TodayRow[]; counts: { scheduled: number; arrived: number; left: number; teachingNow: number; izin: number; sakit: number; alpa: number; notYet: number } }
export type WeekSummary = { days: { date: string; hadir: number; izin: number; sakit: number; alpa: number }[] }
export type MonthRow = { teacherId: number; name: string; hadir: number; izin: number; sakit: number; alpa: number; averageHours: number | null }
export type ManualAttendanceInput = { date: string; status: AttendanceStatus; checkIn: string | null; checkOut: string | null; note: string }

const timeCell = (value: unknown): string | null | false => {
  if (value === undefined || value === null || value === '') return null
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : false
}

export function parseManualAttendance(value: unknown): ManualAttendanceInput | BimbelError {
  const input = asRecord(value)
  if (!input) return invalid('Isi permintaan tidak valid.')
  const date = dateValue(input.date)
  if (!date) return invalid('Tanggal wajib diisi.', { date: 'Tanggal wajib diisi.' })
  const status = ['hadir', 'izin', 'sakit', 'alpa'].includes(input.status as string) ? input.status as AttendanceStatus : null
  if (!status) return invalid('Pilih status kehadiran.', { status: 'Pilih status kehadiran.' })
  const note = text(input.note, 300, true)
  if (note === null) return invalid('Catatan paling banyak 300 karakter.', { note: 'Catatan paling banyak 300 karakter.' })
  const checkIn = timeCell(input.checkIn)
  const checkOut = timeCell(input.checkOut)
  if (checkIn === false || checkOut === false) return invalid('Jam harus berbentuk HH:MM.', { checkIn: 'Jam harus berbentuk HH:MM.' })
  if (status === 'hadir') {
    if (!checkIn) return invalid('Isi jam datang.', { checkIn: 'Isi jam datang.' })
    if (checkOut && checkOut <= checkIn) return invalid('Jam pulang harus setelah jam datang.', { checkOut: 'Jam pulang harus setelah jam datang.' })
    return { date, status, checkIn, checkOut, note }
  }
  return { date, status, checkIn: null, checkOut: null, note }
}

export type KioskState =
  | { status: 'new' }
  | { status: 'pending'; code: string; expiresAt: string }
  | { status: 'branch_inactive' }
  | { status: 'paired'; device: string; branch: string; branchId: number; token: string; code: string; windowEndsAt: string; today: string; counts: { scheduled: number; arrived: number; left: number } }

export type KioskDevice = { id: number; name: string; branchId: number; branchName: string; approvedBy: string | null; createdAt: string; lastSeenAt: string | null; revoked: boolean }
export type KioskLookup = { agent: string; createdAt: string; expiresAt: string }

// ---------- Session packages ----------

/** What is left of the packages of an enrollment. */
export type Pack = {
  /** Sessions that may still be used today, and the nearest day some of them expire. */ left: number; until: string | null
  /** Lessons no session covers. */ debt: number
  /** The next package is ordered and not paid. Never told to a teacher. */ unpaid: boolean
  /** The viewer may order the next package. */ refill: boolean
}
/** A package that was paid. `sessions` = `used` + `cancelled` (by credit notes) + `free`; what is `free` once it `expired` is lost. */
export type SessionLot = { id: number; description: string; grantedOn: string; expiresOn: string | null; sessions: number; used: number; cancelled: number; free: number; expired: boolean }
/** The report `Sisa sesi`: an enrollment with a package that is active, or has ended and still owes. */
export type SessionReportRow = { enrollmentId: number; studentId: number; studentName: string; branchName: string; programName: string; feeName: string; status: EnrollmentStatus; pack: Pack }
/** What `Isi ulang paket` orders: the `number`th package, `amount` after its discount. `unpaid`: the invoice to pay first. */
export type RefillOffer = {
  number: number; studentId: number; studentName: string; parentName: string; programName: string; description: string; amount: number
  sessions: number; expiresDays: number | null; left: number; debt: number; unpaid: number | null
}
export type RefillResult = { invoiceId: number; number: string; owed: number }

/** What a debt of sessions would cost (`Selesaikan hutang sesi`): `price` per session, null while the package has none. */
export type DebtOffer = {
  studentName: string; programName: string; debt: number; /** The date of the oldest owed lesson. */ since: string | null
  sessions: number; price: number | null; /** A package that is ordered pays the debt when it is paid. */ unpaid: string | null
}
/** `debt` is the number the dialog showed, so a choice that is sent twice counts once. */
export type DebtInput = { way: 'tagih' | 'hapus'; debt: number; reason: string }
export const debtNotice = (debt: number) => `Masih hutang ${debt} sesi; selesaikan di Kartu siswa.`

export function parseDebt(value: unknown): DebtInput | BimbelError {
  const input = asRecord(value)
  const way = input?.way
  if (way !== 'tagih' && way !== 'hapus') return invalid('Pilih tagih atau hapus hutangnya.', { way: 'Pilih tagih atau hapus hutangnya.' })
  const reason = way === 'hapus' ? text(input?.reason, 300) : ''
  if (reason === null || (way === 'hapus' && !reason)) return invalid('Alasan wajib diisi.', { reason: 'Alasan wajib diisi.' })
  return { way, debt: intValue(input?.debt, 0, 1_000_000) ?? 0, reason }
}

// ---------- Student attendance ----------

export type LessonStatus = 'hadir' | 'izin' | 'alpa'
export const LESSON_LABEL: Record<LessonStatus, string> = { hadir: 'Hadir', izin: 'Izin', alpa: 'Alpa' }
/** How many days back a teacher may record; admins may always. */
export const TEACHER_DAYS = 7

/** What a record does: a session taken from a package or owed, or a visit, which is locked once it is billed. */
export type LessonEffect = 'paket' | 'hutang' | 'kunjungan' | 'ditagih'
export type Lesson = { id: number; status: LessonStatus; note: string; effect: LessonEffect | null }
/** A lesson on `Kartu siswa`: `cover` is the package that pays for it, `invoiceId` the invoice that billed it. */
export type CardLesson = Lesson & { date: string; startMin: number; programName: string; cover: string | null; invoiceId: number | null }
export type LessonProgram = { enrollmentId: number; name: string; /** Null when the program has no session package. */ pack: Pack | null }
export type LessonRow = {
  startMin: number; /** Null for a lesson outside the schedule. */ endMin: number | null; extra: boolean; teacherId: number | null; teacherName: string | null
  /** Null for a group session: the schedule names nobody. */
  student: { id: number; name: string } | null
  /** What the student can attend that day; `enrollmentId` is the one of the record, or the one to start with. */
  programs: LessonProgram[]; enrollmentId: number | null; /** Nothing to attend, because of a leave. */ onLeave: boolean; lesson: Lesson | null
}
export type LessonDay = { date: string; rows: LessonRow[] }
export type LessonStrip = { today: string; days: { date: string; lessons: boolean; /** A scheduled student is not recorded yet. */ waiting: boolean }[] }
export type LessonStudent = { id: number; name: string; grade: number; programs: LessonProgram[] }
/** What a write answers: the student's rows of that day as they are now. */
export type LessonSaved = LessonDay & { studentId: number }
export type LessonInput = { enrollmentId: number; date: string; startMin: number; status: LessonStatus; /** Null keeps the one that is there. */ note: string | null; teacherId: number | null; fresh: boolean }

const LONG_NOTE = 'Catatan paling banyak 200 karakter.'
export const lessonNote = (value: unknown): string | BimbelError => text(value, 200, true) ?? invalid(LONG_NOTE, { note: LONG_NOTE })

export function parseLesson(value: unknown): LessonInput | BimbelError {
  const input = asRecord(value)
  const enrollmentId = parseId(input?.enrollmentId)
  if (!input || enrollmentId === null) return invalid('Pilih programnya.', { enrollmentId: 'Pilih programnya.' })
  const date = dateValue(input.date)
  if (!date) return invalid('Tanggal wajib diisi.', { date: 'Tanggal wajib diisi.' })
  const startMin = intValue(input.startMin, 0, 1439)
  if (startMin === null) return invalid('Jam mulai wajib diisi.', { startMin: 'Jam mulai wajib diisi.' })
  const status = input.status as LessonStatus
  if (typeof status !== 'string' || !Object.hasOwn(LESSON_LABEL, status)) return invalid('Pilih Hadir, Izin, atau Alpa.', { status: 'Pilih Hadir, Izin, atau Alpa.' })
  const note = input.note === undefined ? null : lessonNote(input.note)
  if (isError(note)) return note
  const teacherId = input.teacherId == null ? null : parseId(input.teacherId)
  if (teacherId === null && input.teacherId != null) return invalid('Guru tidak valid.')
  return { enrollmentId, date, startMin, status, note, teacherId, fresh: input.fresh === true }
}

// ---------- Dashboards (phase 8) ----------

export type BranchCard = {
  branchId: number; name: string; code: string; active: boolean
  students: number; unassigned: number; teachers: number
  /** Students with a teacher over all the places the branch's teachers have (teachers × quota). */
  slotsUsed: number; slotsTotal: number
  income: number; expense: number
  overdueStudents: number; overdueAmount: number
  scheduledToday: number; arrivedToday: number
}
export type MonthPoint = { year: number; month: number; income: number; expense: number }

/** Transfers that wait for verification. */
export type WaitingSum = { count: number; amount: number }
export type CentralDashboard = { kind: 'central'; month: { year: number; month: number }; cards: BranchCard[]; chart: MonthPoint[]; unpriced: Unpriced[]; waiting: WaitingSum }
export type BranchDashboard = {
  kind: 'branch'; branchId: number; branchName: string; month: { year: number; month: number }
  card: BranchCard
  unassignedStudents: { id: number; name: string; grade: number; level: Level }[]
  freeTeachers: { id: number; name: string; used: number; quota: number }[]
  todaySessions: { id: number; startMin: number; endMin: number; teacherName: string; studentName: string | null }[]
  attendance: { scheduled: number; arrived: number; left: number; teachingNow: number; notYet: number }
  /** Invoices due this month. `billed` leaves the voided ones out. */
  invoices: { count: number; billed: number; paid: number; lunas: number; sebagian: number; belum_bayar: number; batal: number }
  /** Fees of active enrollments nobody priced yet. Only for the central admin, who sets prices. */
  unpriced: Unpriced[]
  waiting: WaitingSum
}
export type TeacherDashboard = {
  kind: 'teacher'; today: DayRecord | null; todayDate: string
  sessions: { id: number; startMin: number; endMin: number; branchName: string; studentName: string | null }[]
  students: number
}
export type Dashboard = CentralDashboard | BranchDashboard | TeacherDashboard
