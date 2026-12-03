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
