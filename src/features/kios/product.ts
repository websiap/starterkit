// Digital products (SPEC 7): the form's fields, their rules and messages, and how a price reads. Browser-safe; the
// Worker's route (product-input.ts) also checks that uploaded files are in R2 and takes their size from there.
import { readAddons, type Addon } from './addon'
import { MEDIA_KEY, MESSAGES } from './contract'
import { FILE_LIMITS, FILE_MESSAGES, readFiles, type ProductFile } from './files'
import { readFlashSale, type FlashInput, type FlashSale } from './flash'
import { whole } from './number'
import type { ReviewTotal } from './review'
import { parseVideo } from './video'

export const PRODUCT_LAYOUTS = { default: 'Biasa', grid: 'Grid', besar: 'Gambar besar', ringkas: 'Ringkas' } as const
export type ProductLayout = keyof typeof PRODUCT_LAYOUTS
export const ASK_MODES = { required: 'Wajib', on: 'Boleh kosong', off: 'Tidak ditanya' } as const
export type AskMode = keyof typeof ASK_MODES

export const PRODUCT_LIMITS = {
  title: 100, description: 100_000, files: 10, price: 100_000_000,
  stock: 1_000_000, maxPerOrder: 100, button: 30, success: 1000, questions: 5, question: 100, choices: 30, choice: 100, ...FILE_LIMITS,
}
export const DEFAULT_BUTTON = 'Beli Sekarang'

export const PRODUCT_MESSAGES = {
  ...FILE_MESSAGES,
  title: 'Judul wajib diisi.',
  titleTooLong: 'Judul maksimal 100 karakter.',
  descriptionTooLong: 'Deskripsi maksimal 100.000 karakter.',
  files: 'Tambahkan minimal satu file atau link.',
  tooManyFiles: 'Maksimal 10 file dan link.',
  price: 'Harga minimal Rp1.000 atau 0 untuk gratis.',
  compare: 'Harga coret harus lebih tinggi dari harga jual.',
  minPrice: 'Harga minimal tidak boleh negatif.',
  suggested: 'Harga saran tidak boleh di bawah harga minimal.',
  priceTooHigh: 'Harga maksimal Rp100.000.000.',
  stock: 'Stok harus angka 0 sampai 1.000.000, atau kosong untuk tanpa batas.',
  maxPerOrder: 'Maksimal per pesanan harus angka 1 sampai 100, atau kosong.',
  button: 'Teks tombol maksimal 30 karakter.',
  success: 'Pesan setelah membeli maksimal 1.000 karakter.',
  layout: 'Tata letak tidak dikenal.',
  ask: 'Pilihan pertanyaan tidak dikenal.',
  questions: 'Maksimal 5 pertanyaan.',
  question: 'Pertanyaan wajib diisi, maksimal 100 karakter.',
  choices: 'Isi pilihan jawaban, satu per baris.',
  tooManyChoices: 'Maksimal 30 pilihan jawaban, masing-masing 100 karakter.',
  image: 'Gambar tidak valid. Unggah ulang.',
  type: 'Jenis harga tidak dikenal.',
  maxPerOrderOrder: (n: number) => `Maksimal ${n} per pesanan.`,
} as const

/** A question for the buyer: free text, or one of `choices` (SPEC 26). */
export type Question = { label: string; required: boolean; choices?: string[] }

/** A product as the form sends it once the route has read it (uploads checked in R2). The description is HTML, sanitised there (SPEC 25). */
export type ProductInput = {
  title: string; description: string; imageKey: string
  /** A YouTube or TikTok address, '' for none (SPEC 26). */
  videoUrl: string
  priceType: 'fixed' | 'pwyw'; price: number; comparePrice: number | null; minPrice: number; suggestedPrice: number
  stock: number | null; maxPerOrder: number | null; buttonLabel: string; successMessage: string; layout: ProductLayout
  askName: AskMode; askPhone: AskMode; questions: Question[]; files: ProductFile[]
  /** The product block's show window (SPEC 7 lists it in the form). */
  showFrom: number | null; showUntil: number | null
  /** The sale that has not ended, or null for none (SPEC 17). */
  flash: FlashInput | null
  /** Extras in the creator's order (SPEC 18); with `addonRequired` a buyer takes at least one. */
  addons: Addon[]; addonRequired: boolean
  /** "Tampilkan ulasan" (SPEC 19). */
  showReviews: boolean
  /** "Tampilkan jumlah terjual" (SPEC 26). */
  showSold: boolean
}

/** A product as the editor reads it back. */
export type Product = Omit<ProductInput, 'flash'> & { id: number; code: string; deleted: boolean; flash: FlashSale | null
  /** Imported and not saved since: what is left to do by hand (SPEC 21). */
  importNotes: string[] | null
  /** The shown reviews; null for none, or with "Tampilkan ulasan" off. */
  reviews: ReviewTotal | null
  /** Units in paid orders; null for none, or with "Tampilkan jumlah terjual" off. */
  sold: number | null
}

/** What a storefront needs of a product: no files, no questions' answers. `flash` may be only scheduled: pages show `atMoment` of it. */
export type ProductCard = Pick<Product, 'code' | 'title' | 'imageKey' | 'priceType' | 'price' | 'comparePrice' | 'minPrice' | 'stock' | 'layout' | 'flash' | 'reviews' | 'sold'>

const rupiah = new Intl.NumberFormat('id-ID')
export const rp = (n: number) => `Rp${rupiah.format(n)}`
export const soldText = (n: number) => `${rupiah.format(n)} terjual`

/** How a price reads on the storefront. */
export function priceText(p: Pick<Product, 'priceType' | 'price' | 'minPrice'>): string {
  if (p.priceType === 'pwyw') return p.minPrice > 0 ? `Bayar sesukamu, mulai ${rp(p.minPrice)}` : 'Bayar sesukamu'
  return p.price === 0 ? 'Gratis' : rp(p.price)
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
/** Answers to choose from: one line each, without empty or repeated ones. */
export const cleanChoices = (raw: unknown[]) => [...new Set(raw.map((c) => text(c).replace(/\s+/g, ' ')).filter(Boolean))]

/** Checks a product's fields. The show window is read apart (`readWindow`), and uploads in R2 by the route. */
export function parseProduct(raw: unknown, now = Date.now()): { ok: true; value: ProductInput } | { ok: false; error: string } {
  const r = isRecord(raw) ? raw : {}
  const fail = (error: string) => ({ ok: false, error }) as const
  const M = PRODUCT_MESSAGES
  const title = text(r.title)
  if (!title) return fail(M.title)
  if (title.length > PRODUCT_LIMITS.title) return fail(M.titleTooLong)
  const description = typeof r.description === 'string' ? r.description.trim() : ''
  if (description.length > PRODUCT_LIMITS.description) return fail(M.descriptionTooLong)
  const imageKey = text(r.imageKey)
  if (imageKey && !MEDIA_KEY.test(imageKey)) return fail(M.image)
  const videoUrl = text(r.videoUrl)
  if (videoUrl && !parseVideo(videoUrl)) return fail(MESSAGES.video)

  const read = readFiles(r.files)
  if (!read.ok) return read
  const files = read.value
  if (!files.length) return fail(M.files)
  if (files.length > PRODUCT_LIMITS.files) return fail(M.tooManyFiles)

  const priceType = r.priceType
  if (priceType !== 'fixed' && priceType !== 'pwyw') return fail(M.type)
  let price = 0, comparePrice: number | null = null, minPrice = 0, suggestedPrice = 0
  if (priceType === 'fixed') {
    const p = whole(r.price) ?? 0, compare = whole(r.comparePrice)
    if (Number.isNaN(p) || (p !== 0 && p < 1000)) return fail(M.price)
    if (p > PRODUCT_LIMITS.price) return fail(M.priceTooHigh)
    if (compare !== null && (Number.isNaN(compare) || compare <= p)) return fail(M.compare)
    if (compare !== null && compare > PRODUCT_LIMITS.price) return fail(M.priceTooHigh)
    price = p; comparePrice = compare
  } else {
    const min = whole(r.minPrice) ?? 0, suggested = whole(r.suggestedPrice) ?? min
    if (Number.isNaN(min)) return fail(M.minPrice)
    if (Number.isNaN(suggested) || suggested < min) return fail(M.suggested)
    if (suggested > PRODUCT_LIMITS.price) return fail(M.priceTooHigh)
    minPrice = min; suggestedPrice = suggested
  }

  const flash = readFlashSale(r.flash, { priceType, price }, now)
  if (!flash.ok) return flash

  const addonRequired = r.addonRequired === true
  const addons = readAddons(r.addons, addonRequired)
  if (!addons.ok) return addons

  const stock = whole(r.stock)
  if (stock !== null && (Number.isNaN(stock) || stock > PRODUCT_LIMITS.stock)) return fail(M.stock)
  const maxPerOrder = whole(r.maxPerOrder)
  if (maxPerOrder !== null && (Number.isNaN(maxPerOrder) || maxPerOrder < 1 || maxPerOrder > PRODUCT_LIMITS.maxPerOrder)) return fail(M.maxPerOrder)
  const buttonLabel = text(r.buttonLabel) || DEFAULT_BUTTON
  if (buttonLabel.length > PRODUCT_LIMITS.button) return fail(M.button)
  const successMessage = text(r.successMessage).replace(/\r\n?/g, '\n')
  if (successMessage.length > PRODUCT_LIMITS.success) return fail(M.success)
  const layout = r.layout ?? 'default'
  if (typeof layout !== 'string' || !Object.hasOwn(PRODUCT_LAYOUTS, layout)) return fail(M.layout)
  const askName = r.askName ?? 'required', askPhone = r.askPhone ?? 'off'
  if (typeof askName !== 'string' || !Object.hasOwn(ASK_MODES, askName) || typeof askPhone !== 'string' || !Object.hasOwn(ASK_MODES, askPhone)) return fail(M.ask)
  const questions: Question[] = []
  const asked = Array.isArray(r.questions) ? r.questions : []
  if (asked.length > PRODUCT_LIMITS.questions) return fail(M.questions)
  for (const q of asked) {
    const label = isRecord(q) ? text(q.label) : ''
    if (!label || label.length > PRODUCT_LIMITS.question) return fail(M.question)
    const question: Question = { label, required: isRecord(q) && q.required === true }
    if (isRecord(q) && Array.isArray(q.choices)) {
      const choices = cleanChoices(q.choices)
      if (!choices.length) return fail(M.choices)
      if (choices.length > PRODUCT_LIMITS.choices || choices.some((c) => c.length > PRODUCT_LIMITS.choice)) return fail(M.tooManyChoices)
      question.choices = choices
    }
    questions.push(question)
  }
  return { ok: true, value: {
    title, description, imageKey, videoUrl, priceType, price, comparePrice, minPrice, suggestedPrice, stock, maxPerOrder, buttonLabel, successMessage,
    layout: layout as ProductLayout, askName: askName as AskMode, askPhone: askPhone as AskMode, questions, files, showFrom: null, showUntil: null, flash: flash.value, addons: addons.value, addonRequired, showReviews: r.showReviews !== false, showSold: r.showSold === true,
  } }
}
