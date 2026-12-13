// Bundle (pure): a package of groups; in each group the buyer picks one product (and its variation). A group may be
// optional, offered ticked or unticked. The package's price is worked out from the picks' own prices: their sum
// (Total Jumlah), a flat price, a cut in rupiah, or a percentage off. In the cart a bundle is its picks, one cart line
// each, tagged with the bundle and an instance key; cart-pricing.ts checks the picks and spreads the price over them.
import { MEDIA_KEY, slugify, type FieldErrors } from './contract'
import type { StoreProduct } from './picker'

export type BundleOptional = 'no' | 'checked' | 'unchecked'
export type BundlePriceType = 'total' | 'flat' | 'cut' | 'percent'
export const BUNDLE_OPTIONAL_LABELS: Record<BundleOptional, string> = { no: 'Wajib', checked: 'Opsional, dicentang', unchecked: 'Opsional, tidak dicentang' }
export const BUNDLE_PRICE_LABELS: Record<BundlePriceType, string> = { total: 'Total Jumlah', flat: 'Harga Flat', cut: 'Potongan (Rp)', percent: 'Potongan (%)' }

export type BundleGroupInput = { name: string; optional: BundleOptional; products: string[] }
export type BundleInput = {
  name: string; slug: string; description: string; image: string | null; visibility: 'public' | 'hidden'
  groups: BundleGroupInput[]; priceType: BundlePriceType; priceValue: number
}
/** A bundle for staff: its groups' products with names, so the form can show them. */
export type Bundle = Omit<BundleInput, 'groups'> & {
  id: number; code: string; createdAt: number; updatedAt: number
  groups: (Omit<BundleGroupInput, 'products'> & { products: { id: number; code: string; name: string }[] })[]
}
export type BundleSummary = { code: string; name: string; slug: string; visibility: 'public' | 'hidden'; groups: number; priceType: BundlePriceType; priceValue: number; image: string | null }

/** What pricing needs of a bundle: its groups' product codes and its price rule. */
export type BundleRule = { code: string; name: string; groups: { optional: BundleOptional; codes: string[] }[]; priceType: BundlePriceType; priceValue: number }
/** A cart line's place in a bundle: which bundle, which instance of it in this cart, and which group. */
export type BundleRef = { code: string; key: string; group: number }

/** The storefront's bundle page. A group's index is its place in a cart line's `BundleRef`. */
export type StoreBundle = {
  code: string; slug: string; name: string; description: string; image: string | null; priceType: BundlePriceType; priceValue: number
  groups: { name: string; optional: BundleOptional; products: StoreProduct[] }[]
}
export type StoreBundleCard = { slug: string; name: string; image: string | null; priceType: BundlePriceType; priceValue: number }

export const BUNDLE_LIMITS = { name: 120, description: 5000, groups: 10, products: 50, groupName: 80, money: 1_000_000_000_000 } as const

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const PRICE_TYPES: BundlePriceType[] = ['total', 'flat', 'cut', 'percent']
const OPTIONAL: BundleOptional[] = ['no', 'checked', 'unchecked']

export function parseBundle(value: unknown): { value: BundleInput } | FieldErrors | null {
  if (!isRecord(value) || !Array.isArray(value.groups)) return null
  const L = BUNDLE_LIMITS
  const errors: Record<string, string> = {}
  const name = text(value.name)
  if (!name || name.length > L.name) errors.name = 'Isi nama bundle.'
  const slug = text(value.slug) || slugify(name)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) errors.slug = 'Slug hanya huruf kecil, angka, dan tanda hubung.'
  const description = text(value.description)
  if (description.length > L.description) errors.description = `Maks. ${L.description} karakter.`
  const image = value.image === null || value.image === undefined || value.image === '' ? null : typeof value.image === 'string' && MEDIA_KEY.test(value.image) ? value.image : undefined
  if (image === undefined) return null
  const visibility = value.visibility === 'hidden' ? 'hidden' : value.visibility === 'public' ? 'public' : null
  if (!visibility) return null
  const priceType = PRICE_TYPES.includes(value.priceType as BundlePriceType) ? value.priceType as BundlePriceType : null
  if (!priceType) return null
  const priceValue = priceType === 'total' ? 0 : value.priceValue
  if (!Number.isInteger(priceValue) || (priceValue as number) < 0 || (priceValue as number) > L.money) errors.priceValue = 'Isi angka yang benar.'
  else if (priceType === 'percent' && ((priceValue as number) < 1 || (priceValue as number) > 99)) errors.priceValue = 'Potongan 1–99%.'
  else if (priceType === 'flat' && (priceValue as number) < 1) errors.priceValue = 'Isi harga bundle.'
  if (!value.groups.length) errors.groups = 'Tambahkan minimal satu grup.'
  if (value.groups.length > L.groups) errors.groups = `Maks. ${L.groups} grup.`
  const groups: BundleGroupInput[] = []
  for (const g of value.groups.slice(0, L.groups)) {
    if (!isRecord(g) || !OPTIONAL.includes(g.optional as BundleOptional) || !Array.isArray(g.products)) return null
    if (!g.products.every((c) => typeof c === 'string' && c.length <= 40)) return null
    const groupName = text(g.name)
    const products = [...new Set(g.products as string[])]
    if (!groupName || groupName.length > L.groupName) errors.groups = 'Setiap grup perlu nama.'
    else if (!products.length) errors.groups = `Grup "${groupName}" belum berisi produk.`
    else if (products.length > L.products) errors.groups = `Grup "${groupName}": maks. ${L.products} produk.`
    groups.push({ name: groupName, optional: g.optional as BundleOptional, products })
  }
  if (groups.length && groups.every((g) => g.optional !== 'no')) errors.groups = 'Minimal satu grup harus wajib.'
  if (Object.keys(errors).length) return { errors }
  return { value: { name, slug, description, image, visibility, groups, priceType, priceValue: priceValue as number } }
}

/** One bundle's price from the sum of its picks' prices. Never below zero. */
export function bundleTotal(type: BundlePriceType, value: number, sum: number): number {
  switch (type) {
    case 'total': return sum
    case 'flat': return value
    case 'cut': return Math.max(0, sum - value)
    case 'percent': return Math.max(0, sum - Math.round((sum * value) / 100))
  }
}

/** Spreads `target` over items priced `base`, in proportion, as whole rupiah; the rounding remainder goes to the first. */
export function spreadPrice(base: number[], target: number): number[] {
  const sum = base.reduce((a, b) => a + b, 0)
  if (!base.length) return []
  const out = sum === 0 ? base.map((_, i) => (i === 0 ? target : 0)) : base.map((b) => Math.floor((b * target) / sum))
  out[0]! += target - out.reduce((a, b) => a + b, 0)
  return out
}

/** Why a set of picks is not a valid instance of the bundle (null when it is). `picks` are the group index and product code of each line. */
export function bundlePicksError(rule: BundleRule, picks: { group: number; code: string }[]): string | null {
  const seen = new Set<number>()
  for (const p of picks) {
    const group = rule.groups[p.group]
    if (!group || seen.has(p.group) || !group.codes.includes(p.code)) return 'Isi paket berubah.'
    seen.add(p.group)
  }
  if (rule.groups.some((g, i) => g.optional === 'no' && !seen.has(i))) return 'Isi paket berubah.'
  return null
}

export const BUNDLE_KEY = /^[0-9a-z]{6,16}$/
