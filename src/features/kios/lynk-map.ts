// A lynk.id product block as a Kioslink product, with a note for everything dropped or changed (SPEC 21). Pure: the
// description is sanitised and the image copied by the route.
import { ADDON_LIMITS, type Addon } from './addon'
import { isRecord } from './lynk'
import { cleanChoices, DEFAULT_BUTTON, PRODUCT_LIMITS, priceText, rp, type ProductInput, type Question } from './product'

export const IMPORT_REASONS = {
  type: 'Jenis ini belum didukung.',
  variants: 'Produk dengan varian belum didukung.',
  low: 'Harga di bawah Rp1.000 belum didukung.',
  high: 'Harga di atas Rp100.000.000 belum didukung.',
  price: 'Harga produk ini tidak terbaca.',
  name: 'Produk ini tidak punya nama.',
} as const

/** A product as the import page lists it; `reason`: why it cannot be imported. */
export type ImportItem = { id: string; name: string; price: string; reason: string | null; imported: boolean }

type Raw = Record<string, unknown>
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const amount = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null)
const cut = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value)
const list = (names: string[]) => names.map((n) => `"${n}"`).join(', ')

type Price = Pick<ProductInput, 'priceType' | 'price' | 'comparePrice' | 'minPrice' | 'suggestedPrice'>
function priceOf(raw: Raw): Price | string {
  const max = PRODUCT_LIMITS.price
  if (raw.price_type === 'pay_as_you_wish') {
    const minPrice = amount(raw.min_price) ?? 0, suggestedPrice = Math.max(amount(raw.suggested_price) ?? 0, minPrice)
    if (minPrice > max) return IMPORT_REASONS.high
    return { priceType: 'pwyw', price: 0, comparePrice: null, minPrice, suggestedPrice: Math.min(suggestedPrice, max) }
  }
  const price = amount(raw.price), before = amount(raw.original_price)
  if (price === null) return IMPORT_REASONS.price
  if (price !== 0 && price < 1000) return IMPORT_REASONS.low
  if (price > max) return IMPORT_REASONS.high
  return { priceType: 'fixed', price, comparePrice: before !== null && before > price && before <= max ? before : null, minPrice: 0, suggestedPrice: 0 }
}

/** Why a block cannot be imported, or its price. */
function check(raw: Raw): Price | string {
  if (raw.type !== 'digital') return IMPORT_REASONS.type
  if (raw.has_variants === true || (isRecord(raw.variants) && Array.isArray(raw.variants.items) && raw.variants.items.length)) return IMPORT_REASONS.variants
  if (!text(raw.name)) return IMPORT_REASONS.name
  return priceOf(raw)
}

export function importItem(raw: Raw, id: string, imported: boolean): ImportItem {
  const price = check(raw)
  return { id, name: cut(text(raw.name) || 'Tanpa nama', 200), price: typeof price === 'string' ? '' : priceText(price), reason: typeof price === 'string' ? price : null, imported }
}

/** The product and what the seller must finish by hand. `description` is lynk.id's HTML, not sanitised yet. */
export function mapBlock(raw: Raw): { ok: true; product: Omit<ProductInput, 'imageKey'>; imageUrl: string; notes: string[] } | { ok: false; error: string } {
  const price = check(raw)
  if (typeof price === 'string') return { ok: false, error: price }
  const notes: string[] = ['Tambahkan file atau link produk. lynk.id tidak memberikannya.']
  const name = text(raw.name)
  if (name.length > PRODUCT_LIMITS.title) notes.push(`Judul dipotong menjadi 100 karakter. Aslinya: "${cut(name, 300)}".`)
  if (raw.original_price !== null && raw.original_price !== undefined && price.priceType === 'fixed')
    notes.push('Harga yang disalin adalah harga saat diimpor. Jika di lynk.id sedang ada diskon, periksa harga jual dan harga coretnya.')

  // Add-ons (SPEC 18): name and price only; their files are not in the API.
  const addons: Addon[] = [], leftOut: string[] = []
  for (const a of (Array.isArray(raw.addons) ? raw.addons : []).filter(isRecord)) {
    const addon = text(a.name), cost = amount(a.price)
    if (!addon || cost === null || (cost !== 0 && cost < 1000) || cost > ADDON_LIMITS.price || addons.length === ADDON_LIMITS.addons) {
      leftOut.push(`${addon || 'tanpa nama'}${cost === null ? '' : ` (${rp(cost)})`}`)
      continue
    }
    if (addon.length > ADDON_LIMITS.name) notes.push(`Nama add-on dipotong menjadi 100 karakter: ${list([cut(addon, 100)])}.`)
    addons.push({ id: null, name: cut(addon, ADDON_LIMITS.name), description: '', price: cost, files: [] })
  }
  if (addons.length) notes.push('Tambahkan file atau link add-on, jika ada yang dikirim ke pembeli.')
  if (leftOut.length) notes.push(`Add-on yang tidak disalin (maksimal 10, harga 0 atau minimal Rp1.000): ${cut(list(leftOut), 600)}.`)
  const mustChoose = raw.has_required_addon === true
  if (mustChoose && !addons.length) notes.push('Wajib pilih add-on dimatikan, karena tidak ada add-on yang bisa disalin.')

  const questions: Question[] = [], dropped: string[] = []
  for (const q of (Array.isArray(raw.questions) ? raw.questions : []).filter(isRecord)) {
    const label = text(q.title) || text(q.key)
    if (!label) continue
    if (questions.length === PRODUCT_LIMITS.questions) { dropped.push(cut(label, 100)); continue }
    if (label.length > PRODUCT_LIMITS.question) notes.push(`Pertanyaan dipotong menjadi 100 karakter: ${list([cut(label, 300)])}.`)
    const question: Question = { label: cut(label, PRODUCT_LIMITS.question), required: q.required === true }, name = list([cut(label, 100)])
    // One answer per question: the API takes a single `answer` and says nothing of several (SPEC 26).
    const given = cleanChoices(Array.isArray(q.choices) ? q.choices : [])
    const choices = cleanChoices(given.map((c) => cut(c, PRODUCT_LIMITS.choice))).slice(0, PRODUCT_LIMITS.choices)
    if (choices.length) {
      question.choices = choices
      if (choices.length < given.length || given.some((c) => c.length > PRODUCT_LIMITS.choice)) notes.push(`Pilihan jawaban ${name} tidak disalin utuh (maksimal 30 pilihan, masing-masing 100 karakter). Periksa daftarnya.`)
      if (q.is_other === true) notes.push(`Di lynk.id, pertanyaan ${name} juga menerima jawaban lain yang diketik pembeli. Di sini pembeli hanya memilih dari daftar. Tambahkan pilihan "Lainnya" jika perlu.`)
    } else if (q.type === 'multiple_choice') notes.push(`Pertanyaan ${name} menjadi isian bebas, karena lynk.id tidak memberikan pilihannya.`)
    questions.push(question)
  }
  if (dropped.length) notes.push(`Pertanyaan yang tidak disalin (maksimal 5): ${cut(list(dropped), 600)}.`)

  const quantity = isRecord(raw.quantity) ? raw.quantity : {}, unlimited = quantity.is_unlimited === true
  if (!unlimited) notes.push(`Isi jumlah stok. Sekarang 0, karena lynk.id hanya memberi tahu bahwa stoknya ${quantity.in_stock === true ? 'masih ada' : 'terbatas'}.`)
  const limit = amount(quantity.limit_per_checkout) ?? 0
  if (limit > PRODUCT_LIMITS.maxPerOrder) notes.push(`Maksimal per pesanan menjadi 100. Di lynk.id: ${limit}.`)

  const fields = isRecord(raw.buyer_fields) ? raw.buyer_fields : {}
  const asks = (field: string) => isRecord(fields[field]) && fields[field].required === true
  return { ok: true, imageUrl: typeof raw.image_url === 'string' ? raw.image_url : '', notes, product: {
    title: cut(name, PRODUCT_LIMITS.title), videoUrl: '', description: typeof raw.description === 'string' ? raw.description : '', ...price,
    stock: unlimited ? null : 0, maxPerOrder: limit ? Math.min(limit, PRODUCT_LIMITS.maxPerOrder) : null,
    buttonLabel: DEFAULT_BUTTON, successMessage: '', layout: 'default', askName: asks('name') ? 'required' : 'on', askPhone: asks('phone') ? 'required' : 'off',
    questions, files: [], showFrom: null, showUntil: null, flash: null, addons, addonRequired: mustChoose && addons.length > 0, showReviews: true, showSold: false,
  } }
}
