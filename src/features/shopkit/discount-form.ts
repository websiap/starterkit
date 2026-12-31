// The staff form of a Diskon (pure): its input, what the list and form read back, and the checks.
import type { FieldErrors } from './contract'
import { isPaymentMethod } from './payment'
import { DISCOUNT_TYPE_LABELS, SHIPPING_TYPES, type Discount, type DiscountType } from './discounts'

export type DiscountInput = Omit<Discount, 'id'> & { tags: string[]; notes: string }
/** A saved discount: `publicId` (`I-xxxxx`) names it in URLs; `uses` counts orders that kept it. */
export type StoredDiscount = DiscountInput & { id: number; publicId: string; uses: number; createdAt: number; updatedAt: number }
/** Names for the ids a saved discount points at, for the form's chips. */
export type DiscountLabels = { products: { id: number; name: string }[]; customers: { id: number; name: string }[]; freeProduct: string | null }
export type DiscountDetail = StoredDiscount & { labels: DiscountLabels }
export const DISCOUNT_LIMITS = { name: 80, code: 30, notes: 1000, tags: 20, tag: 40, ids: 500, money: 1_000_000_000, qty: 100_000 } as const
export const DISCOUNT_ID = /^I-[A-Za-z0-9]{5}$/

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const int = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const optional = (v: unknown, min: number, max: number): number | null | undefined => (v === null || v === undefined ? null : int(v, min, max) ? v as number : undefined)
const ids = (v: unknown): number[] | null => (Array.isArray(v) && v.length <= DISCOUNT_LIMITS.ids && v.every((x) => int(x, 1, 2 ** 53)) ? [...new Set(v as number[])] : null)
const time = (v: unknown): number | null | undefined => (v === null || v === undefined ? null : int(v, 0, 8.64e15) ? v as number : undefined)

export function parseDiscount(value: unknown): { value: DiscountInput } | FieldErrors | null {
  if (!isRecord(value)) return null
  const L = DISCOUNT_LIMITS
  const errors: Record<string, string> = {}
  const type = value.type as DiscountType
  if (!(type in DISCOUNT_TYPE_LABELS)) return null
  const name = text(value.name)
  if (!name || name.length > L.name) errors.name = `Isi nama diskon (maks. ${L.name} karakter).`
  const code = text(value.code).toUpperCase()
  if (code && (code.length > L.code || !/^[A-Z0-9_-]+$/.test(code))) errors.code = 'Kode kupon hanya huruf, angka, - dan _.'
  const affiliate = value.affiliate === true
  if (affiliate && !code) errors.code = 'Kupon afiliasi membutuhkan kode kupon.'
  const percent = type === 'percent' || type === 'shipping_percent'
  const needsValue = !['free_product', 'free_shipping'].includes(type)
  const rawValue = needsValue ? value.value : (value.value ?? 0)
  if (!int(rawValue, needsValue ? 1 : 0, percent ? 100 : L.money)) errors.value = percent ? 'Isi persen 1–100.' : 'Isi nilai potongan.'
  const maxAmount = optional(value.maxAmount, 1, L.money)
  if (maxAmount === undefined) errors.maxAmount = 'Isi batas maksimal yang benar.'
  let freeProduct: Discount['freeProduct'] = null
  if (type === 'free_product') {
    const f = isRecord(value.freeProduct) ? value.freeProduct : null
    if (!f || typeof f.code !== 'string' || !Array.isArray(f.combo) || !f.combo.every((r) => Number.isInteger(r)) || !int(f.qty, 1, 1000)) errors.freeProduct = 'Pilih produk gratis dan jumlahnya.'
    else freeProduct = { code: f.code, combo: f.combo as number[], qty: f.qty as number }
  }
  const minTotal = optional(value.minTotal, 1, L.money), minQty = optional(value.minQty, 1, L.qty)
  if (minTotal === undefined) errors.minTotal = 'Isi total pembelian yang benar.'
  if (minQty === undefined) errors.minQty = 'Isi kuantitas yang benar.'
  const payment = isPaymentMethod(value.payment) ? value.payment : null
  const lists = { customerIds: ids(value.customerIds), groupIds: ids(value.groupIds), productIds: ids(value.productIds), catalogIds: ids(value.catalogIds), categoryIds: ids(value.categoryIds) }
  if (Object.values(lists).some((l) => l === null)) return null
  const startsAt = time(value.startsAt), endsAt = time(value.endsAt)
  if (startsAt === undefined || endsAt === undefined) return null
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt) errors.endsAt = 'Waktu selesai harus setelah waktu mulai.'
  const maxUses = optional(value.maxUses, 1, L.qty * 10), maxPerCustomer = optional(value.maxPerCustomer, 1, L.qty)
  if (maxUses === undefined) errors.maxUses = 'Isi angka yang benar.'
  if (maxPerCustomer === undefined) errors.maxPerCustomer = 'Isi angka yang benar.'
  const tags = Array.isArray(value.tags) ? [...new Set(value.tags.map(text).filter(Boolean))] : null
  if (!tags) return null
  if (tags.length > L.tags || tags.some((t) => t.length > L.tag)) errors.tags = `Maks. ${L.tags} tag.`
  const notes = text(value.notes)
  if (notes.length > L.notes) errors.notes = `Catatan maks. ${L.notes} karakter.`
  if (Object.keys(errors).length) return { errors }
  return { value: {
    name, type, value: rawValue as number, maxAmount: SHIPPING_TYPES.includes(type) || percent ? maxAmount! : null, freeProduct,
    minTotal: minTotal!, minQty: minQty!, payment, customerIds: lists.customerIds!, groupIds: lists.groupIds!, productIds: lists.productIds!,
    catalogIds: lists.catalogIds!, categoryIds: lists.categoryIds!, startsAt, endsAt, code, maxUses: maxUses!, maxPerCustomer: maxPerCustomer!,
    stackable: value.stackable !== false, active: value.active !== false, affiliate, tags, notes,
  } }
}
