// Add-ons (SPEC 18): optional extras sold with a product. Browser-safe: the form, the checkout, and the server share it.
import { readFiles, type ProductFile } from './files'
import { whole } from './number'

export const ADDON_LIMITS = { addons: 10, name: 100, description: 300, files: 5, price: 100_000_000 }
export const ADDON_MESSAGES = {
  tooMany: 'Maksimal 10 add-on.',
  name: 'Nama add-on wajib diisi.',
  nameTooLong: 'Nama add-on maksimal 100 karakter.',
  description: 'Deskripsi add-on maksimal 300 karakter.',
  price: 'Harga add-on minimal Rp1.000 atau 0 untuk gratis.',
  priceTooHigh: 'Harga maksimal Rp100.000.000.',
  files: 'Maksimal 5 file dan link per add-on.',
  required: 'Tambahkan add-on dulu, atau matikan wajib pilih.',
  choose: 'Pilih minimal satu add-on.',
  missing: 'Add-on tidak tersedia. Muat ulang halaman.',
} as const

/** An add-on as the form edits it; `id` is null for a new one. */
export type Addon = { id: number | null; name: string; description: string; price: number; files: ProductFile[] }
/** An add-on as the checkout offers it: never its files. */
export type AddonOffer = { id: number; name: string; description: string; price: number }
/** An add-on as an order keeps it: the name and price of that moment. */
export type OrderAddon = { name: string; price: number }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export function readAddons(raw: unknown, required: boolean): { ok: true; value: Addon[] } | { ok: false; error: string } {
  const M = ADDON_MESSAGES, L = ADDON_LIMITS
  const fail = (error: string) => ({ ok: false, error }) as const
  const given = Array.isArray(raw) ? raw : []
  if (given.length > L.addons) return fail(M.tooMany)
  const addons: Addon[] = []
  for (const a of given) {
    const r = isRecord(a) ? a : {}
    const name = text(r.name), description = text(r.description).replace(/\r\n?/g, '\n'), price = whole(r.price) ?? 0
    if (!name) return fail(M.name)
    if (name.length > L.name) return fail(M.nameTooLong)
    if (description.length > L.description) return fail(M.description)
    if (Number.isNaN(price) || (price !== 0 && price < 1000)) return fail(M.price)
    if (price > L.price) return fail(M.priceTooHigh)
    const files = readFiles(r.files)
    if (!files.ok) return files
    if (files.value.length > L.files) return fail(M.files)
    addons.push({ id: Number.isSafeInteger(r.id) ? r.id as number : null, name, description, price, files: files.value })
  }
  if (required && !addons.length) return fail(M.required)
  return { ok: true, value: addons }
}

/** The add-ons an order chose, in the creator's order; null when one is not offered (removed, or another product's). */
export function chosenAddons(offers: AddonOffer[], ids: number[]): AddonOffer[] | null {
  return ids.every((id) => offers.some((o) => o.id === id)) ? offers.filter((o) => ids.includes(o.id)) : null
}
