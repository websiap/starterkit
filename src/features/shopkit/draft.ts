// Draft order (Berdu's Order > Draft): an order staff put together by hand, saved as a form until Tetapkan Order turns
// it into a real order. Pure: shared by the admin pages, the routes, and the Durable Object.
import { isPaymentMethod, type PaymentMethod } from './payment'
import type { FieldErrors } from './contract'
import { CUSTOMER_CODE } from './customer'
import { parseOrderEdit, REJECT_REASON_MAX, SHIPMENT_LIMITS, type OrderEdit } from './order'

export type DraftItem = { code: string; combo: number[]; qty: number; price: number | null }
/** Expired Setelah: the store's setting, never, or minutes after Tetapkan Order. */
export type DraftExpiry = 'default' | 'never' | number

export type DraftInput = {
  items: DraftItem[]
  /** A customer from the list (`C-xxxxx`), or null for a typed buyer. */
  customer: string | null
  name: string; phone: string; email: string
  pickup: boolean; district: string; address: string; postalCode: string
  /** Berat khusus in grams, or null for the items' own weight. */
  grams: number | null
  shippingName: string; shippingCost: number | null; shippingEstimate: string; courierId: number | null
  payment: PaymentMethod
  dropshipper: { name: string; phone: string } | null
  expireAfter: DraftExpiry
  /** Tanggal Order, or null for the moment it is set. */
  orderDate: number | null
  staffNote: string
}

/** A draft item as the form shows it, with the product's current name and normal price. */
export type DraftLine = DraftItem & { name: string; variant: string; unitPrice: number | null; unitGrams: number; missing: boolean }
export type DraftDetail = {
  number: string; input: DraftInput; lines: DraftLine[]; customerName: string | null
  subtotal: number; grams: number; total: number | null; actor: string | null; createdAt: number; updatedAt: number
}
/** Buat Draft's answer: the number, and each item's price before an override (the customer's reseller price, if any). */
export type DraftSaved = { number: string; unitPrices: (number | null)[] }
export type DraftRow = { number: string; name: string; items: number; total: number | null; actor: string | null; updatedAt: number }
/** Tetapkan Order's dialog. */
export type DraftFinalize = { email: string; phone: string; reduceStock: boolean }

export const DRAFT_NUMBER = /^DR\d{8,}$/
export const STAFF_NOTE_LIMIT = REJECT_REASON_MAX * 4
const EXPIRY_MAX = 60 * 24 * 90

export const emptyDraft = (): DraftInput => ({
  items: [], customer: null, name: '', phone: '', email: '', pickup: false, district: '', address: '', postalCode: '', grams: null,
  shippingName: '', shippingCost: null, shippingEstimate: '', courierId: null, payment: 'transfer', dropshipper: null,
  expireAfter: 'default', orderDate: null, staffNote: '',
})

const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max * 4
const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

/**
 * Buat Draft: a draft may be unfinished, so only shapes and limits are checked here; Tetapkan Order checks the rest
 * (`draftAsOrder`). Null for a wrong shape (400).
 */
export function parseDraft(value: unknown): { value: DraftInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.items) || v.items.length > 100 || typeof v.pickup !== 'boolean' || !isPaymentMethod(v.payment)) return null
  for (const key of ['name', 'phone', 'email', 'district', 'address', 'postalCode', 'shippingName', 'shippingEstimate', 'staffNote']) if (!str(v[key], 500)) return null
  const errors: Record<string, string> = {}
  const items: DraftItem[] = []
  for (const raw of v.items as unknown[]) {
    const item = (raw ?? {}) as Record<string, unknown>
    if (typeof item.code !== 'string' || !Array.isArray(item.combo) || !item.combo.every((n) => Number.isInteger(n))) return null
    if (item.price !== null && !int(item.price, 0, 10_000_000_000)) return null
    if (!int(item.qty, 1, 100_000)) { errors.items = 'Jumlah barang harus 1 atau lebih.'; continue }
    items.push({ code: item.code, combo: item.combo as number[], qty: item.qty as number, price: item.price as number | null })
  }
  if (v.customer !== null && (typeof v.customer !== 'string' || !CUSTOMER_CODE.test(v.customer))) return null
  if (v.grams !== null && !int(v.grams, 0, 1_000_000_000)) errors.grams = 'Isi berat yang benar.'
  if (v.shippingCost !== null && !int(v.shippingCost, 0, 100_000_000)) errors.shippingCost = 'Isi ongkos kirim yang benar.'
  if (v.courierId !== null && !Number.isInteger(v.courierId)) return null
  if (v.expireAfter !== 'default' && v.expireAfter !== 'never' && !int(v.expireAfter, 1, EXPIRY_MAX)) errors.expireAfter = 'Isi waktu expired yang benar.'
  if (v.orderDate !== null && !int(v.orderDate, 0, 8_640_000_000_000_000)) return null
  if ((v.staffNote as string).trim().length > STAFF_NOTE_LIMIT) errors.staffNote = `Catatan paling banyak ${STAFF_NOTE_LIMIT} karakter.`
  if ((v.shippingName as string).trim().length > SHIPMENT_LIMITS.courier) errors.shippingName = `Nama kurir paling banyak ${SHIPMENT_LIMITS.courier} karakter.`
  let dropshipper: DraftInput['dropshipper'] = null
  if (v.dropshipper !== null) {
    const d = (v.dropshipper ?? {}) as Record<string, unknown>
    if (!str(d.name, 100) || !str(d.phone, 30)) return null
    dropshipper = { name: (d.name as string).trim(), phone: (d.phone as string).trim() }
  }
  if (Object.keys(errors).length) return { errors }
  const s = (key: string) => (v[key] as string).trim()
  return { value: {
    items, customer: v.customer as string | null, name: s('name'), phone: s('phone'), email: s('email').toLowerCase(),
    pickup: v.pickup as boolean, district: s('district'), address: s('address'), postalCode: s('postalCode'), grams: v.grams as number | null,
    shippingName: s('shippingName'), shippingCost: v.shippingCost as number | null, shippingEstimate: s('shippingEstimate').slice(0, 60),
    courierId: v.courierId as number | null, payment: v.payment as PaymentMethod, dropshipper, expireAfter: v.expireAfter as DraftExpiry,
    orderDate: v.orderDate as number | null, staffNote: s('staffNote'),
  } }
}

/** Tetapkan Order checks a draft as Edit Order checks an order: buyer, address, courier, and items. */
export function draftAsOrder(input: DraftInput, opts?: { allowLooseEmail?: boolean }): { value: OrderEdit } | FieldErrors {
  const parsed = parseOrderEdit({ ...input, items: input.items }, opts)
  return parsed ?? { errors: { items: 'Draft tidak lengkap.' } }
}

export function parseDraftFinalize(value: unknown): { value: DraftFinalize } | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.email !== 'string' || typeof v.phone !== 'string' || typeof v.reduceStock !== 'boolean') return null
  return { value: { email: v.email.trim().toLowerCase(), phone: v.phone.trim(), reduceStock: v.reduceStock } }
}
