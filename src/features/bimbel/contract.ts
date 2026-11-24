// Shared by routes, server code and the browser: types and input parsing. No React, Hono, or database imports.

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
}

/** The error shape every server function returns; `reply()` in http.ts turns it into a JSON error. */
export type BimbelError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429 }

export const isError = (value: unknown): value is BimbelError =>
  !!value && typeof value === 'object' && 'error' in value && 'status' in value

export const forbidden: BimbelError = { error: 'Anda tidak punya akses ke halaman ini.', status: 403 }
export const notFound = (what = 'Data'): BimbelError => ({ error: `${what} tidak ditemukan.`, status: 404 })
export const invalid = (error: string): BimbelError => ({ error, status: 400 })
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
  /** True once a receipt carries the code: it can no longer change. */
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
