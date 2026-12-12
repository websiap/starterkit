// Katalog: a named product set, chosen by hand or by conditions (Berdu's Nama / Harga / Tags / Kategori). Pure: the
// server, the admin form's preview, and later discounts and the storefront use the same matcher.
import type { FieldErrors } from './contract'

export const TEXT_OPS = { starts: 'Dimulai dengan', ends: 'Berakhir dengan', contains: 'Memuat', not_contains: 'Tidak memuat' } as const
export const PRICE_OPS = { gte: 'Paling sedikit', lte: 'Paling banyak', eq: 'Sama dengan' } as const
export const CATEGORY_OPS = { is: 'Adalah', is_not: 'Bukan' } as const
export const CONDITION_FIELDS = { name: 'Nama', price: 'Harga', tags: 'Tags', category: 'Kategori' } as const

export type CatalogCondition =
  | { field: 'name' | 'tags'; op: keyof typeof TEXT_OPS; value: string }
  | { field: 'price'; op: keyof typeof PRICE_OPS; value: number }
  | { field: 'category'; op: keyof typeof CATEGORY_OPS; value: number }
export type CatalogMatch = 'all' | 'any'
export type CatalogKind = 'manual' | 'auto'

export type CatalogInput = { name: string; slug: string; kind: CatalogKind; match: CatalogMatch; conditions: CatalogCondition[]; productIds: number[] }
export type Catalog = CatalogInput & { id: number; products: number }
export type CatalogSummary = { id: number; name: string; slug: string; kind: CatalogKind; products: number }

/** What a condition reads from a product. `price` is the lowest price (null without one). */
export type CatalogProduct = { name: string; price: number | null; tags: string[]; categoryId: number | null }

export const CATALOG_LIMITS = { name: 80, conditions: 20, value: 100, products: 500 } as const

function text(op: keyof typeof TEXT_OPS, subject: string, value: string) {
  const s = subject.toLocaleLowerCase('id'), v = value.toLocaleLowerCase('id')
  return op === 'starts' ? s.startsWith(v) : op === 'ends' ? s.endsWith(v) : s.includes(v)
}

function holds(product: CatalogProduct, condition: CatalogCondition): boolean {
  switch (condition.field) {
    case 'name': return condition.op === 'not_contains' ? !text('contains', product.name, condition.value) : text(condition.op, product.name, condition.value)
    case 'tags': return condition.op === 'not_contains'
      ? !product.tags.some((tag) => text('contains', tag, condition.value))
      : product.tags.some((tag) => text(condition.op, tag, condition.value))
    case 'price': {
      const price = product.price
      if (price === null) return false
      return condition.op === 'gte' ? price >= condition.value : condition.op === 'lte' ? price <= condition.value : price === condition.value
    }
    case 'category': return condition.op === 'is' ? product.categoryId === condition.value : product.categoryId !== condition.value
  }
}

/** A catalog without conditions matches nothing. */
export function catalogMatches(product: CatalogProduct, match: CatalogMatch, conditions: CatalogCondition[]): boolean {
  if (!conditions.length) return false
  return match === 'all' ? conditions.every((c) => holds(product, c)) : conditions.some((c) => holds(product, c))
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const count = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000_000_000

function parseCondition(raw: unknown): CatalogCondition | null {
  if (!isRecord(raw)) return null
  const { field, op, value } = raw
  if ((field === 'name' || field === 'tags') && typeof op === 'string' && Object.hasOwn(TEXT_OPS, op) && typeof value === 'string'
    && value.trim() && value.trim().length <= CATALOG_LIMITS.value) return { field, op: op as keyof typeof TEXT_OPS, value: value.trim() }
  if (field === 'price' && typeof op === 'string' && Object.hasOwn(PRICE_OPS, op) && count(value)) return { field, op: op as keyof typeof PRICE_OPS, value: value as number }
  if (field === 'category' && typeof op === 'string' && Object.hasOwn(CATEGORY_OPS, op) && count(value) && (value as number) > 0) return { field, op: op as keyof typeof CATEGORY_OPS, value: value as number }
  return null
}

export function parseCatalog(value: unknown): { value: CatalogInput } | FieldErrors {
  if (!isRecord(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const errors: Record<string, string> = {}
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  if (!name || name.length > CATALOG_LIMITS.name) errors.name = `Isi nama katalog (maks. ${CATALOG_LIMITS.name} karakter).`
  const slug = typeof value.slug === 'string' ? value.slug.trim() : ''
  if (slug && (slug.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))) errors.slug = 'Slug hanya huruf kecil, angka, dan tanda hubung.'
  const kind = value.kind === 'manual' || value.kind === 'auto' ? value.kind : null
  if (!kind) errors.kind = 'Pilih tipe katalog.'
  const match = value.match === 'any' ? 'any' : 'all'

  const conditions: CatalogCondition[] = []
  if (!Array.isArray(value.conditions) || value.conditions.length > CATALOG_LIMITS.conditions) errors.conditions = `Maks. ${CATALOG_LIMITS.conditions} kondisi.`
  else for (const [i, raw] of value.conditions.entries()) {
    const condition = parseCondition(raw)
    if (!condition) { errors.conditions = `Kondisi ke-${i + 1} tidak valid.`; break }
    conditions.push(condition)
  }
  if (kind === 'auto' && !errors.conditions && !conditions.length) errors.conditions = 'Tambahkan paling tidak satu kondisi.'

  const ids = Array.isArray(value.productIds) && value.productIds.every((id) => Number.isSafeInteger(id) && (id as number) > 0) ? [...new Set(value.productIds as number[])] : null
  if (!ids || ids.length > CATALOG_LIMITS.products) errors.productIds = `Maks. ${CATALOG_LIMITS.products} produk.`

  if (Object.keys(errors).length) return { errors }
  return { value: { name, slug, kind: kind!, match, conditions: kind === 'auto' ? conditions : [], productIds: kind === 'manual' ? ids! : [] } }
}
