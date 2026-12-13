// Spesifikasi Produk (Berdu's app): named tables of rows (Bahan: Katun Combed 30s), each attachable to many products and
// shown on their pages. Pure: shared by the admin pages and the DO.
import type { FieldErrors } from './contract'

export type SpecRow = { label: string; value: string }
export type SpecTable = { id: number; name: string; rows: SpecRow[]; products: number }
export type SpecTableInput = { name: string; rows: SpecRow[] }
export const SPEC_LIMITS = { name: 60, rows: 30, label: 60, value: 300 }

export function parseSpecTable(raw: unknown): { value: SpecTableInput } | FieldErrors {
  const body = (raw ?? {}) as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > SPEC_LIMITS.name) errors.name = `Isi nama spesifikasi (paling banyak ${SPEC_LIMITS.name} karakter).`
  const list = Array.isArray(body.rows) ? body.rows : []
  const rows: SpecRow[] = []
  for (const item of list) {
    const r = (item ?? {}) as Record<string, unknown>
    const label = typeof r.label === 'string' ? r.label.trim() : ''
    const value = typeof r.value === 'string' ? r.value.trim() : ''
    if (!label && !value) continue
    if (!label || !value || label.length > SPEC_LIMITS.label || value.length > SPEC_LIMITS.value) {
      errors.rows = `Setiap baris perlu nama (maks. ${SPEC_LIMITS.label} karakter) dan isi (maks. ${SPEC_LIMITS.value} karakter).`
      continue
    }
    rows.push({ label, value })
  }
  if (!errors.rows && (!rows.length || rows.length > SPEC_LIMITS.rows)) errors.rows = `Isi 1 sampai ${SPEC_LIMITS.rows} baris.`
  return Object.keys(errors).length ? { errors } : { value: { name, rows } }
}
