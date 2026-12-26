// Types, options, and input parsing shared by Shopkit's routes, server code, and pages. Pure: settings.ts and the
// browser import it too.
import { INVOICE_FORMATS, type InvoiceFormat } from './invoice'
import type { Group, Opts, PriceRule, ResellerRule, StockRule, WeightRule } from './pricing'

export { INVOICE_FORMATS, type InvoiceFormat }
export type { Group, Opts, PriceRule, ResellerRule, StockRule, WeightRule }

type Option = { value: string; label: string }

export const TIMEZONES: Option[] = [
  { value: 'Asia/Jakarta', label: '(GMT+07:00) WIB, Asia/Jakarta' },
  { value: 'Asia/Makassar', label: '(GMT+08:00) WITA, Asia/Makassar' },
  { value: 'Asia/Jayapura', label: '(GMT+09:00) WIT, Asia/Jayapura' },
]

export const OUT_OF_STOCK: Option[] = [
  { value: 'keep', label: 'Pertahankan produk' },
  { value: 'hide', label: 'Sembunyikan produk' },
]

/** "Kurangi stok ketika", in Berdu's order. */
export const REDUCE_STOCK_ON: Option[] = [
  { value: 'shipment', label: 'Pengiriman Order' },
  { value: 'buyer_confirm', label: 'Konfirmasi Pembayaran (oleh Pembeli)' },
  { value: 'staff_confirm', label: 'Konfirmasi Pembayaran (oleh Staf Admin)' },
  { value: 'checkout', label: 'Checkout' },
]

const HOUR = 60
const DAY = 24 * HOUR
const duration = (minutes: number) => minutes % DAY === 0 ? `${minutes / DAY} hari` : `${minutes / HOUR} jam`
const minutes = (list: number[]): Option[] => list.map((m) => ({ value: String(m), label: duration(m) }))
const before = (list: number[]): Option[] => list.map((m) => ({ value: String(m), label: `${duration(m)} sebelumnya` }))

/** Values are minutes; `never` turns the feature off. */
export const EXPIRE_AFTER: Option[] = [{ value: 'never', label: 'Tidak akan expired' },
  ...minutes([2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 8 * HOUR, 12 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 7 * DAY, 14 * DAY, 21 * DAY, 30 * DAY])]
export const EXPIRY_WARNING: Option[] = [{ value: 'never', label: 'Tidak dikirim' },
  ...before([HOUR, 2 * HOUR, 3 * HOUR, 5 * HOUR, 6 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 7 * DAY, 14 * DAY, 21 * DAY, 28 * DAY])]
export const UNPAID_REMINDER: Option[] = [{ value: 'never', label: 'Tidak dikirim' },
  ...minutes([HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 6 * HOUR, 12 * HOUR, 18 * HOUR, DAY, 2 * DAY, 3 * DAY, 4 * DAY, 5 * DAY, 6 * DAY, 7 * DAY, 10 * DAY, 14 * DAY, 21 * DAY, 28 * DAY, 35 * DAY, 42 * DAY])]

/** Checkout Tertinggal's reminder email: minutes after the buyer's last change. */
export const ABANDONED_REMINDER: Option[] = [{ value: 'never', label: 'Tidak dikirim' }, ...minutes([HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY])]

export const INVOICE_FORMAT_OPTIONS: Option[] = INVOICE_FORMATS.map((value) => ({ value, label: value }))

/** Pengaturan > General. `storeName` is the starter's `site.title`; the rest are `shopkit.*` settings. */
export type GeneralSettings = {
  storeName: string
  timezone: string
  storeAddress: string
  /** Kecamatan code from the local region data, or ''. */
  storeDistrict: string
  storePostalCode: string
  storePhone: string
  allowBackorder: boolean
  outOfStock: string
  reduceStockOn: string
  expireAfter: string
  expiryWarning: string
  invoicePrefix: string
  invoiceFormat: InvoiceFormat
  invoiceStart: number
  unpaidReminder: string
  /** Fitur Pre Order. */
  preorder: boolean
  /** Fitur PO List (po.ts). */
  poList: boolean
  /** Fitur Rating & Review (review.ts). */
  reviews: boolean
  /** Fitur Variasi produk. */
  variations: boolean
}

/** Each field of the General page and the setting it is stored in. */
export const GENERAL_KEYS = {
  storeName: 'site.title',
  timezone: 'shopkit.timezone',
  storeAddress: 'shopkit.storeAddress',
  storeDistrict: 'shopkit.storeDistrict',
  storePostalCode: 'shopkit.storePostalCode',
  storePhone: 'shopkit.storePhone',
  allowBackorder: 'shopkit.allowBackorder',
  outOfStock: 'shopkit.outOfStock',
  reduceStockOn: 'shopkit.reduceStockOn',
  expireAfter: 'shopkit.expireAfter',
  expiryWarning: 'shopkit.expiryWarning',
  invoicePrefix: 'shopkit.invoicePrefix',
  invoiceFormat: 'shopkit.invoiceFormat',
  invoiceStart: 'shopkit.invoiceStart',
  unpaidReminder: 'shopkit.unpaidReminder',
  preorder: 'shopkit.preorder',
  poList: 'shopkit.poList',
  reviews: 'shopkit.reviews',
  variations: 'shopkit.variations',
} as const satisfies Record<keyof GeneralSettings, string>

/** Answer of a save that failed validation: messages by field. */
export type FieldErrors = { errors: Record<string, string> }

/** Image keys in R2 (random, never reused). */
export const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png)$/
/** Digital product files in R2: private (never served at /media), downloaded only through a paid order's invoice. */
export const DIGITAL_KEY = /^d-[0-9a-f]{32}$/

/** What a digital product gives the buyer: an uploaded file, or a link (Google Drive, a course page, ...). */
export type DigitalFile =
  | { kind: 'file'; key: string; name: string; size: number }
  | { kind: 'link'; name: string; url: string }
export const DIGITAL_LIMITS = { files: 10, name: 120, url: 2000, note: 2000, bytes: 25 * 1024 * 1024 }

// ---------------------------------------------------------------------------------------------------------------
// Products

export const VISIBILITY = ['public', 'hidden', 'link'] as const
export type Visibility = (typeof VISIBILITY)[number]
export const VISIBILITY_LABELS: Record<Visibility, string> = { public: 'Aktif', hidden: 'Tersembunyi', link: 'Hanya lewat link' }

export const PRODUCT_LIMITS = {
  name: 200, description: 20_000, tags: 20, tag: 40, images: 10, groups: 3, groupName: 40, options: 100, optionName: 60,
  rules: 500, sku: 60, slug: 80, seoTitle: 120, seoDescription: 300, money: 1_000_000_000_000, qty: 1_000_000,
  stock: 1_000_000_000, grams: 100_000_000, dimension: 10_000,
} as const

export type ProductInput = {
  name: string
  description: string
  visibility: Visibility
  categoryId: number | null
  tags: string[]
  images: string[]
  minQty: number
  maxQty: number | null
  trackStock: boolean
  allowBackorder: boolean
  /** Centimetres. */
  length: number | null
  width: number | null
  height: number | null
  varyPrice: boolean
  varyStock: boolean
  varyWeight: boolean
  wholesale: boolean
  /** Empty: made from the name. */
  slug: string
  seoTitle: string
  seoDescription: string
  seoHidden: boolean
  /** Tipe Produk Digital: nothing ships; `digitalFiles` and `digitalNote` go to the buyer once the order is paid. */
  digital?: boolean
  digitalFiles?: DigitalFile[]
  digitalNote?: string
  /** Spesifikasi Produk shown on the page; left out means none. */
  specTableId?: number | null
  /** Pre Order: ready in N days after payment, or by a date (YYYY-MM-DD). Null or left out: ready stock. */
  preorder?: PreOrder | null
  groups: Group[]
  priceRules: PriceRule[]
  /** Prices per reseller group; a group without rules pays the normal price. */
  resellerRules: ResellerRule[]
  stockRules: StockRule[]
  weightRules: WeightRule[]
}

/** `archivedAt`: set when Hapus archived the product because orders name it (it stays hidden until restored). */
/** A pre-order estimate: Waktu proses (days after payment) or Perkiraan siap (a date in the store's time zone). */
export type PreOrder = { days: number; date?: undefined } | { date: string; days?: undefined }
export const PREORDER_MAX_DAYS = 365

/** A pre-order estimate from a form, or undefined when it is malformed. */
export function parsePreOrder(raw: unknown): PreOrder | null | undefined {
  if (raw === null || raw === undefined) return null
  if (!isRecord(raw)) return undefined
  if (raw.date === undefined || raw.date === null) return int(raw.days, 1, PREORDER_MAX_DAYS) ? { days: raw.days as number } : undefined
  if (raw.days !== undefined && raw.days !== null) return undefined
  return typeof raw.date === 'string' && validDate(raw.date) ? { date: raw.date } : undefined
}

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)

export type Product = ProductInput & { id: number; code: string; createdAt: number; updatedAt: number; archivedAt: number | null }

export type ProductSummary = {
  id: number
  code: string
  name: string
  slug: string
  visibility: Visibility
  image: string | null
  category: string | null
  price_min: number | null
  price_max: number | null
  track_stock: number
  stock_total: number
  updated_at: number
}

export type Category = { id: number; name: string; slug: string; position: number; products: number }

export type StockRow = {
  id: number
  product_code: string
  product_name: string
  rule: string
  sku: string
  stock: number
}

export type StockHistoryRow = {
  id: number
  product_code: string | null
  product_name: string
  rule: string
  change: number
  final: number
  reason: string
  ref: string | null
  actor: string | null
  at: number
}

/** Stock-history reasons as Berdu words them. */
export const STOCK_REASONS: Record<string, string> = {
  edit: 'Staf edit produk', add: 'Staf tambah stok', set: 'Staf setel stok', import: 'Impor', checkout: 'Checkout',
  return: 'Retur order', draft: 'Draft ditetapkan', restore: 'Stok dikembalikan', reported: 'Konfirmasi pembayaran pembeli', paid: 'Order dibayar', shipment: 'Order dikirim', order_reduce: 'Staf kurangi stok order', order_edit: 'Order diedit',
}

export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, PRODUCT_LIMITS.slug).replace(/-+$/, '')
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const int = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null)

/** The digital tab's list; null when any entry is malformed. Names default to the file name or the link. */
function parseDigitalFiles(raw: unknown): DigitalFile[] | null {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.length > DIGITAL_LIMITS.files) return null
  const files: DigitalFile[] = []
  for (const item of raw) {
    if (!isRecord(item)) return null
    const name = text(item.name ?? '', DIGITAL_LIMITS.name)
    if (name === null) return null
    if (item.kind === 'file' && typeof item.key === 'string' && DIGITAL_KEY.test(item.key) && int(item.size, 0, DIGITAL_LIMITS.bytes)) {
      files.push({ kind: 'file', key: item.key, name: name || 'file', size: item.size as number })
    } else if (item.kind === 'link' && typeof item.url === 'string' && item.url.length <= DIGITAL_LIMITS.url && /^https?:\/\/[^\s]+$/i.test(item.url.trim())) {
      files.push({ kind: 'link', name: name || item.url.trim(), url: item.url.trim() })
    } else return null
  }
  return files
}

/**
 * Checks a product form. Field errors are keyed like the form's tabs: `name`, `groups`, `priceRules`, `stockRules`,
 * `weightRules`, and so on. Rules must name only options that exist, and rules of a kind that does not vary must
 * all be "Apa Saja". The category and existing stock-rule ids are checked by the server.
 */
export function parseProduct(value: unknown): { value: ProductInput } | FieldErrors {
  if (!isRecord(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const errors: Record<string, string> = {}
  const L = PRODUCT_LIMITS

  const name = text(value.name, L.name)
  if (!name) errors.name = `Isi nama produk (maks. ${L.name} karakter).`
  const description = text(value.description ?? '', L.description)
  if (description === null) errors.description = `Deskripsi maks. ${L.description.toLocaleString('id-ID')} karakter.`
  const visibility = VISIBILITY.includes(value.visibility as Visibility) ? value.visibility as Visibility : null
  if (!visibility) errors.visibility = 'Pilih visibilitas.'
  const categoryId = value.categoryId === null || value.categoryId === undefined ? null : int(value.categoryId, 1, 2 ** 53) ? value.categoryId as number : NaN
  if (Number.isNaN(categoryId)) errors.categoryId = 'Kategori tidak valid.'

  const tags = Array.isArray(value.tags) ? [...new Set(value.tags.map((t) => text(t, L.tag)).filter((t): t is string => !!t))] : null
  if (!tags || tags.length > L.tags || (value.tags as unknown[]).some((t) => text(t, L.tag) === null)) errors.tags = `Maks. ${L.tags} tag, masing-masing maks. ${L.tag} karakter.`
  const images = Array.isArray(value.images) && value.images.every((k) => typeof k === 'string' && MEDIA_KEY.test(k)) ? [...new Set(value.images as string[])] : null
  if (!images || images.length > L.images) errors.images = `Maks. ${L.images} gambar.`

  const minQty = int(value.minQty, 1, L.qty) ? value.minQty as number : null
  if (minQty === null) errors.minQty = 'Jumlah minimal paling sedikit 1.'
  const maxQty = value.maxQty === null || value.maxQty === undefined ? null : int(value.maxQty, 1, L.qty) ? value.maxQty as number : NaN
  if (Number.isNaN(maxQty) || (maxQty !== null && minQty !== null && maxQty < minQty)) errors.maxQty = 'Jumlah maksimal harus kosong atau tidak kurang dari jumlah minimal.'
  const dimension = (key: 'length' | 'width' | 'height') => {
    const v = value[key]
    if (v === null || v === undefined) return null
    if (int(v, 0, L.dimension)) return v as number
    errors[key] = `Ukuran dalam cm, 0 sampai ${L.dimension.toLocaleString('id-ID')}.`
    return null
  }
  const bool = (key: string) => value[key] === true
  const digital = bool('digital')
  const digitalNote = text(value.digitalNote ?? '', DIGITAL_LIMITS.note)
  if (digitalNote === null) errors.digitalNote = `Catatan untuk pembeli maks. ${DIGITAL_LIMITS.note.toLocaleString('id-ID')} karakter.`
  const digitalFiles = digital ? parseDigitalFiles(value.digitalFiles) : []
  if (!digitalFiles) errors.digitalFiles = `Maks. ${DIGITAL_LIMITS.files} file atau link; link diawali http:// atau https://, nama maks. ${DIGITAL_LIMITS.name} karakter.`
  else if (digital && !digitalFiles.length && !digitalNote) errors.digitalFiles = 'Tambahkan file, link, atau catatan yang diterima pembeli.'
  const preorder = parsePreOrder(value.preorder)
  if (preorder === undefined) errors.preorder = `Isi waktu proses 1 sampai ${PREORDER_MAX_DAYS} hari, atau tanggal perkiraan siap.`
  else if (preorder && digital) errors.preorder = 'Produk digital tidak bisa pre-order.'
  const slug = typeof value.slug === 'string' ? value.slug.trim() : ''
  if (slug && (slug.length > L.slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))) errors.slug = 'Slug hanya huruf kecil, angka, dan tanda hubung.'
  const seoTitle = text(value.seoTitle ?? '', L.seoTitle)
  if (seoTitle === null) errors.seoTitle = `Judul SEO maks. ${L.seoTitle} karakter.`
  const seoDescription = text(value.seoDescription ?? '', L.seoDescription)
  if (seoDescription === null) errors.seoDescription = `Meta deskripsi maks. ${L.seoDescription} karakter.`

  const groups = parseGroups(value.groups, errors)
  const varyPrice = bool('varyPrice'), varyStock = bool('varyStock'), varyWeight = bool('varyWeight'), wholesale = bool('wholesale')
  const trackStock = bool('trackStock')

  const opts = (raw: unknown, varies: boolean): Opts | null => {
    if (!groups || !Array.isArray(raw) || raw.length !== groups.length) return null
    const out: Opts = []
    for (const [i, ref] of raw.entries()) {
      if (ref === null) out.push(null)
      else if (varies && typeof ref === 'number' && groups[i]!.options.some((o) => o.ref === ref)) out.push(ref)
      else return null
    }
    return out
  }
  const rules = <T>(key: string, raw: unknown, varies: boolean, label: string, parse: (rule: Record<string, unknown>, o: Opts) => T | null): T[] | null => {
    if (!Array.isArray(raw) || raw.length > L.rules) { errors[key] = `Maks. ${L.rules} aturan ${label}.`; return null }
    const out: T[] = []
    for (const [i, rule] of raw.entries()) {
      const o = isRecord(rule) ? opts(rule.opts, varies) : null
      const parsed = o && isRecord(rule) ? parse(rule, o) : null
      if (!parsed) { errors[key] ??= `Aturan ${label} ke-${i + 1} tidak valid${varies ? '' : ' (tanpa variasi, semua kondisi harus Apa Saja)'}.`; return null }
      out.push(parsed)
    }
    return out
  }
  const money = (v: unknown) => int(v, 0, L.money)
  const optionalMoney = (v: unknown) => v === null || v === undefined || money(v)

  const priceRules = rules('priceRules', value.priceRules, varyPrice, 'harga', (rule, o) => {
    if (!money(rule.price) || !optionalMoney(rule.compareAt) || !optionalMoney(rule.cost)) return null
    const ruleMin = rule.minQty === undefined ? 1 : rule.minQty
    if (!int(ruleMin, 1, L.qty) || (!wholesale && ruleMin !== 1)) return null
    return { opts: o, minQty: ruleMin as number, price: rule.price as number, compareAt: (rule.compareAt ?? null) as number | null, cost: (rule.cost ?? null) as number | null }
  })
  if (priceRules && !priceRules.some((rule) => rule.minQty === 1)) errors.priceRules ??= 'Tambahkan paling tidak satu harga (jumlah minimal 1).'
  const resellerRules = rules('resellerRules', value.resellerRules ?? [], varyPrice, 'reseller', (rule, o) => {
    const ruleMin = rule.minQty === undefined ? 1 : rule.minQty
    if (!int(rule.groupId, 1, 2 ** 31) || !money(rule.price) || !int(ruleMin, 1, L.qty) || (!wholesale && ruleMin !== 1)) return null
    return { groupId: rule.groupId as number, opts: o, minQty: ruleMin as number, price: rule.price as number }
  })

  const stockRules = rules('stockRules', value.stockRules, varyStock, 'stok', (rule, o) => {
    const sku = text(rule.sku ?? '', L.sku)
    if (sku === null || !int(rule.stock, -L.stock, L.stock) || (rule.id !== undefined && !int(rule.id, 1, 2 ** 53))) return null
    return { ...(rule.id === undefined ? {} : { id: rule.id as number }), opts: o, sku, stock: rule.stock as number }
  })
  if (stockRules && trackStock && stockRules.length === 0) errors.stockRules ??= 'Tambahkan stok, atau matikan lacak stok.'

  const weightRules = rules('weightRules', value.weightRules, varyWeight, 'berat', (rule, o) => (int(rule.grams, 0, L.grams) ? { opts: o, grams: rule.grams as number } : null))
  if (weightRules && weightRules.length === 0) errors.weightRules ??= 'Isi berat produk.'

  const length = dimension('length'), width = dimension('width'), height = dimension('height')
  if (Object.keys(errors).length) return { errors }
  return {
    value: {
      name: name!, description: description!, visibility: visibility!, categoryId: categoryId as number | null, tags: tags!, images: images!,
      minQty: minQty!, maxQty: maxQty as number | null, trackStock, allowBackorder: bool('allowBackorder'), length, width, height,
      varyPrice, varyStock, varyWeight, wholesale, slug, seoTitle: seoTitle!, seoDescription: seoDescription!, seoHidden: bool('seoHidden'),
      digital, digitalFiles: digitalFiles ?? [], digitalNote: digital ? digitalNote ?? '' : '',
      preorder: preorder ?? null,
      specTableId: typeof value.specTableId === 'number' && Number.isInteger(value.specTableId) && value.specTableId > 0 ? value.specTableId : null,
      groups: groups!, priceRules: priceRules!, resellerRules: resellerRules!, stockRules: stockRules!, weightRules: weightRules!,
    },
  }
}

function parseGroups(raw: unknown, errors: Record<string, string>): Group[] | null {
  const L = PRODUCT_LIMITS
  const fail = (message: string) => { errors.groups = message; return null }
  if (!Array.isArray(raw) || raw.length > L.groups) return fail(`Maks. ${L.groups} grup variasi.`)
  const groups: Group[] = []
  const names = new Set<string>()
  for (const group of raw) {
    const name = isRecord(group) ? text(group.name, L.groupName) : null
    if (!name) return fail(`Isi nama setiap grup variasi (maks. ${L.groupName} karakter).`)
    if (names.has(name.toLowerCase())) return fail(`Nama grup "${name}" dipakai dua kali.`)
    names.add(name.toLowerCase())
    const options = (group as Record<string, unknown>).options
    if (!Array.isArray(options) || options.length === 0 || options.length > L.options) return fail(`Grup "${name}" perlu 1 sampai ${L.options} opsi.`)
    const refs = new Set<number>(), optionNames = new Set<string>()
    const parsed: Group['options'] = []
    for (const option of options) {
      const optionName = isRecord(option) ? text(option.name, L.optionName) : null
      const ref = isRecord(option) ? option.ref : null
      if (!optionName || !int(ref, 1, 1_000_000)) return fail(`Isi nama setiap opsi di grup "${name}" (maks. ${L.optionName} karakter).`)
      if (refs.has(ref as number) || optionNames.has(optionName.toLowerCase())) return fail(`Opsi "${optionName}" di grup "${name}" dipakai dua kali.`)
      refs.add(ref as number); optionNames.add(optionName.toLowerCase())
      parsed.push({ ref: ref as number, name: optionName })
    }
    groups.push({ name, options: parsed })
  }
  return groups
}
