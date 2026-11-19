// Shared by client and server: no React, Hono, or database imports.
import { TEMPLATES, type TemplateKey } from './templates'

export type Currency = { code: string; name: string; symbol: string; precision: number; active: boolean }

/** The books' fixed facts, or null before the setup wizard ran. */
export type Books = {
  base_currency: string
  books_start_date: string
  fiscal_start_month: number
  timezone: string
  lock_date: string | null
  setup_at: string
}

export type BooksState = { books: Books | null; currencies: Currency[]; today: string }

export type SetupInput = {
  baseCurrency: string
  booksStartDate: string
  fiscalStartMonth: number
  timezone: string
  template: TemplateKey
}

/** Time zones offered in Indonesia first (WIB, WITA, WIT), then a few neighbours. */
export const TIMEZONES = [
  { id: 'Asia/Jakarta', label: 'WIB (Jakarta)' },
  { id: 'Asia/Makassar', label: 'WITA (Makassar)' },
  { id: 'Asia/Jayapura', label: 'WIT (Jayapura)' },
  { id: 'Asia/Singapore', label: 'Singapura' },
  { id: 'Asia/Kuala_Lumpur', label: 'Kuala Lumpur' },
  { id: 'UTC', label: 'UTC' },
] as const

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'] as const

/** Whether text is a real calendar date `YYYY-MM-DD` (no 31 February). */
export function isDate(text: unknown): text is string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 1900 && year <= 2999
}

export type FieldError = { error: string; field?: string }

/** Validates the setup wizard's answers. Currency existence is checked on the server. */
export function parseSetup(value: unknown): SetupInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { baseCurrency, booksStartDate, fiscalStartMonth, timezone, template } = value as Record<string, unknown>
  if (typeof baseCurrency !== 'string' || !/^[A-Z]{3}$/.test(baseCurrency)) return { error: 'Pilih mata uang dasar.', field: 'baseCurrency' }
  if (!isDate(booksStartDate)) return { error: 'Tanggal mulai pembukuan tidak valid.', field: 'booksStartDate' }
  if (typeof fiscalStartMonth !== 'number' || !Number.isInteger(fiscalStartMonth) || fiscalStartMonth < 1 || fiscalStartMonth > 12) return { error: 'Pilih bulan awal tahun buku.', field: 'fiscalStartMonth' }
  if (typeof timezone !== 'string' || !TIMEZONES.some((zone) => zone.id === timezone)) return { error: 'Pilih zona waktu.', field: 'timezone' }
  if (typeof template !== 'string' || !(template in TEMPLATES)) return { error: 'Pilih daftar akun awal.', field: 'template' }
  return { baseCurrency, booksStartDate, fiscalStartMonth, timezone, template: template as TemplateKey }
}

/** Answer of every accounting API before the wizard ran. */
export const NOT_SET_UP = { error: 'Pembukuan belum disiapkan. Admin perlu menyelesaikan penyiapan terlebih dahulu.', status: 409 } as const
