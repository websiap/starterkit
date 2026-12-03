// Shared by routes, server code and the browser: types and input parsing. No React, Hono, or database imports.

/** Bendahara is a core admin; kasir a member with a `schoolpay_staff` row (SPEC 2). */
export type Role = 'bendahara' | 'kasir'

/** What the browser learns about the signed-in account. It only hides menu entries; every RPC resolves the actor again. */
export type Me = { role: Role | null }

/** The error shape every server function returns; `reply()` in http.ts turns it into a JSON error. */
export type SchoolpayError = { error: string; status: 400 | 403 | 404 | 409; /** Field messages of a 400 for a form. */ errors?: Record<string, string> }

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
