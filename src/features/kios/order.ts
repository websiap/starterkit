// Checkout, orders, and payment settings (SPEC 8, 9, 10): types, rules, and messages. Browser-safe: the checkout
// script shows the same totals and errors the Durable Object decides with (orders.ts).
import type { OrderMail } from './mail-reason'
import { isAddress } from '@/features/mail/contract'
import { ADDON_MESSAGES, chosenAddons, type AddonOffer, type OrderAddon } from './addon'
import { atMoment, FLASH_MESSAGES, type FlashSale, type RunningSale } from './flash'
import { whole } from './number'
import { rp, type AskMode, type Question } from './product'
import { normalizeCode, VOUCHER_MESSAGES, voucherDiscount, type VoucherTerms } from './voucher'

export const ORDER_STATUSES = ['pending', 'reported', 'paid', 'cancelled', 'expired'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Menunggu Pembayaran', reported: 'Perlu Konfirmasi', paid: 'Lunas', cancelled: 'Dibatalkan', expired: 'Kedaluwarsa',
}
export type PaymentMethod = 'online' | 'transfer' | 'free'
export const METHOD_LABELS: Record<PaymentMethod, string> = { online: 'Pembayaran Online', transfer: 'Transfer Bank', free: 'Gratis' }

/** The tabs of /admin/pesanan and the statuses each shows. */
export const ORDER_TABS = {
  all: { label: 'Semua', statuses: ORDER_STATUSES },
  pending: { label: 'Menunggu', statuses: ['pending'] },
  reported: { label: 'Perlu Konfirmasi', statuses: ['reported'] },
  paid: { label: 'Lunas', statuses: ['paid'] },
  closed: { label: 'Batal/Kedaluwarsa', statuses: ['cancelled', 'expired'] },
} as const satisfies Record<string, { label: string; statuses: readonly OrderStatus[] }>
export type OrderTab = keyof typeof ORDER_TABS

/** The least Duitku takes, in rupiah (SPEC 9). */
export const ONLINE_MIN = 10_000
export const UNIQUE_CODE_MAX = 999
/** Orders per client and per email in the attempts window (15 minutes). */
export const ORDER_LIMITS = { client: 10, email: 5 }

export const CHECKOUT_LIMITS = { email: 254, name: 80, phone: 20, answer: 500, quantity: 100, sender: 80, bank: 40, note: 2000 }

export const ORDER_MESSAGES = {
  email: 'Email tidak valid.',
  stock: 'Stok tidak mencukupi.',
  method: 'Pilih metode pembayaran.',
  consent: 'Setujui syarat terlebih dahulu.',
  required: (label: string) => `${label} wajib diisi.`,
  choice: (label: string) => `Jawaban untuk "${label}" tidak ada dalam pilihan. Muat ulang halaman, lalu pilih lagi.`,
  tooLong: (label: string, max: number) => `${label} maksimal ${max} karakter.`,
  phone: 'Nomor telepon tidak valid.',
  quantity: 'Jumlah tidak valid.',
  maxPerOrder: (n: number) => `Maksimal ${n} per pesanan.`,
  changed: 'Harga berubah. Periksa lagi sebelum memesan.',
  minimum: (n: number) => `Minimal pembayaran ${rp(n)}.`,
  amount: 'Nominal pembayaran tidak valid.',
  onlineMinimum: `Pembayaran online minimal ${rp(ONLINE_MIN)}.`,
  closed: 'Toko belum menerima pesanan.',
  missing: 'Produk tidak ditemukan.',
  limited: 'Terlalu banyak percobaan. Coba lagi nanti.',
  report: 'Nama pengirim dan bank wajib diisi.',
  notPending: 'Pesanan ini tidak menunggu pembayaran.',
  orderMissing: 'Pesanan tidak ditemukan.',
  action: 'Status pesanan sudah berubah. Muat ulang halaman.',
} as const

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const PHONE = /^\+?[\d\s-]{6,20}$/

/** What checkout needs of a product, with the price of the moment. */
export type CheckoutProduct = {
  code: string; title: string; priceType: 'fixed' | 'pwyw'; price: number; minPrice: number; stock: number | null
  maxPerOrder: number | null; askName: AskMode; askPhone: AskMode; questions: Question[]
  /** The flash sale running now: the price is its price. A scheduled sale never reaches the page. */
  sale: RunningSale | null
  /** The extras on offer (SPEC 18); `addonRequired`: at least one must be taken. */
  addons: AddonOffer[]; addonRequired: boolean
}

/** A product as the checkout sells it at a moment. Picks its fields: the result is printed in the page. */
export function checkoutProduct(product: Omit<CheckoutProduct, 'sale'> & { comparePrice: number | null; flash: FlashSale | null }, now: number): CheckoutProduct {
  const p = atMoment(product, now)
  return { code: p.code, title: p.title, priceType: p.priceType, price: p.price, minPrice: p.minPrice, stock: p.stock, maxPerOrder: p.maxPerOrder,
    askName: p.askName, askPhone: p.askPhone, questions: p.questions, sale: p.sale, addons: p.addons, addonRequired: p.addonRequired }
}

/** The checkout form as the buyer sends it. No price but a `pwyw` amount; `addons` are ids, each counted once. */
export type CheckoutInput = {
  quantity: number; amount: number | null; addons: number[]; email: string; name: string; phone: string; answers: string[]
  method: 'online' | 'transfer' | ''; consent: boolean
  /** The voucher code the buyer applied, uppercase; '' for none (SPEC 12: one per order). */
  voucher: string
  /** The total the page showed; the order is refused when the server's differs (SPEC 17). Null: not said. Without the unique code. */
  expectedTotal: number | null
}

/** Reads the form; anything malformed becomes a value the checks below refuse. */
export function readCheckout(raw: unknown): CheckoutInput {
  const r = isRecord(raw) ? raw : {}
  const quantity = typeof r.quantity === 'number' ? r.quantity : typeof r.quantity === 'string' && /^\d{1,4}$/.test(r.quantity) ? Number(r.quantity) : NaN
  const amount = r.amount === null || r.amount === undefined || r.amount === '' ? null
    : typeof r.amount === 'number' ? r.amount : typeof r.amount === 'string' && /^\d{1,12}$/.test(r.amount.replace(/\./g, '')) ? Number(r.amount.replace(/\./g, '')) : NaN
  return {
    quantity, amount,
    addons: Array.isArray(r.addons) ? [...new Set(r.addons.slice(0, 50).map((id) => whole(id) ?? NaN))] : [],
    email: text(r.email).toLowerCase(), name: text(r.name), phone: text(r.phone),
    answers: Array.isArray(r.answers) ? r.answers.slice(0, 10).map(text) : [],
    method: r.method === 'online' || r.method === 'transfer' ? r.method : '',
    consent: r.consent === true,
    voucher: normalizeCode(r.voucher).slice(0, 40),
    expectedTotal: whole(r.expectedTotal),
  }
}

/** `subtotal` is unit price × quantity plus the add-ons (SPEC 16). */
export type Quote = { unit: number; quantity: number; addons: AddonOffer[]; subtotal: number; discount: number; total: number }

/** The amounts of an order before any unique code: the server's own, from the product, the quantity, and the voucher. */
export function quote(product: CheckoutProduct, input: Pick<CheckoutInput, 'quantity' | 'amount' | 'addons'>, voucher: VoucherTerms | null = null):
  { ok: true; value: Quote } | { ok: false; error: string } {
  const M = ORDER_MESSAGES
  const max = product.maxPerOrder ?? CHECKOUT_LIMITS.quantity
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1) return { ok: false, error: M.quantity }
  if (input.quantity > max) return { ok: false, error: M.maxPerOrder(max) }
  let unit = product.price
  if (product.priceType === 'pwyw') {
    const amount = input.amount ?? product.minPrice
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > 100_000_000) return { ok: false, error: M.amount }
    if (amount < product.minPrice) return { ok: false, error: M.minimum(product.minPrice) }
    // An amount between 0 and Rp1.000 cannot be paid by any method: it counts as free only when it is 0.
    if (amount > 0 && amount < 1000) return { ok: false, error: M.minimum(Math.max(product.minPrice, 1000)) }
    unit = amount
  }
  const addons = chosenAddons(product.addons, input.addons)
  if (!addons) return { ok: false, error: ADDON_MESSAGES.missing }
  const subtotal = unit * input.quantity + addons.reduce((sum, a) => sum + a.price, 0)
  const discount = voucher ? voucherDiscount(voucher, subtotal) : 0
  return { ok: true, value: { unit, quantity: input.quantity, addons, subtotal, discount, total: subtotal - discount } }
}

/** The methods the shop offers now (SPEC 9: only configured ones; online from Rp10.000). */
export type ShopState = { open: boolean; transfer: boolean; online: boolean; uniqueCode: boolean }

export const methodsFor = (shop: ShopState, total: number): ('online' | 'transfer')[] =>
  total === 0 ? [] : [...(shop.online && total >= ONLINE_MIN ? ['online' as const] : []), ...(shop.transfer ? ['transfer' as const] : [])]

/**
 * Every check of a checkout that the product and shop decide. Stock is checked again in the write; the voucher's
 * dates, quota, and products are checked there (vouchers.ts), its minimum here.
 */
export function checkCheckout(product: CheckoutProduct, shop: ShopState, input: CheckoutInput, voucher: VoucherTerms | null = null):
  { ok: true; value: Quote & { method: PaymentMethod } } | { ok: false; error: string } {
  const M = ORDER_MESSAGES, L = CHECKOUT_LIMITS
  if (!shop.open) return { ok: false, error: M.closed }
  const q = quote(product, input, voucher)
  if (!q.ok) return q
  if (voucher && q.value.subtotal < voucher.minTotal) return { ok: false, error: VOUCHER_MESSAGES.minimum(voucher.minTotal) }
  if (product.sale && input.voucher) return { ok: false, error: FLASH_MESSAGES.voucher }
  if (product.stock !== null && input.quantity > product.stock) return { ok: false, error: M.stock }
  if (product.sale && product.sale.left !== null && input.quantity > product.sale.left) return { ok: false, error: FLASH_MESSAGES.left(product.sale.left) }
  if (product.addonRequired && !q.value.addons.length) return { ok: false, error: ADDON_MESSAGES.choose }
  if (!isAddress(input.email) || input.email.length > L.email) return { ok: false, error: M.email }
  if (product.askName === 'required' && !input.name) return { ok: false, error: M.required('Nama') }
  if (input.name.length > L.name) return { ok: false, error: M.tooLong('Nama', L.name) }
  if (product.askPhone === 'required' && !input.phone) return { ok: false, error: M.required('Nomor telepon') }
  if (input.phone && !PHONE.test(input.phone)) return { ok: false, error: M.phone }
  for (const [i, question] of product.questions.entries()) {
    const answer = input.answers[i] ?? ''
    if (question.required && !answer) return { ok: false, error: M.required(question.label) }
    if (answer && question.choices && !question.choices.includes(answer)) return { ok: false, error: M.choice(question.label) }
    if (answer.length > L.answer) return { ok: false, error: M.tooLong(question.label, L.answer) }
  }
  const methods = methodsFor(shop, q.value.total)
  let method: PaymentMethod = 'free'
  if (q.value.total > 0) {
    if (input.method === 'online' && shop.online && !methods.includes('online')) return { ok: false, error: M.onlineMinimum }
    if (!input.method || !methods.includes(input.method)) return { ok: false, error: M.method }
    method = input.method
  }
  if (!input.consent) return { ok: false, error: M.consent }
  return { ok: true, value: { ...q.value, method } }
}

/** "Sudah Transfer": who sent the money and from which bank. */
export type TransferReport = { sender: string; bank: string }
export function readTransferReport(raw: unknown): { ok: true; value: TransferReport } | { ok: false; error: string } {
  const r = isRecord(raw) ? raw : {}
  const sender = text(r.sender), bank = text(r.bank)
  if (!sender || !bank) return { ok: false, error: ORDER_MESSAGES.report }
  if (sender.length > CHECKOUT_LIMITS.sender) return { ok: false, error: ORDER_MESSAGES.tooLong('Nama pengirim', CHECKOUT_LIMITS.sender) }
  if (bank.length > CHECKOUT_LIMITS.bank) return { ok: false, error: ORDER_MESSAGES.tooLong('Bank pengirim', CHECKOUT_LIMITS.bank) }
  return { ok: true, value: { sender, bank } }
}

/**
 * A unique code from 1 to `max` that `taken` does not hold: starts at a random code and walks up, wrapping around.
 * Null when every code is taken (the order then goes without one). Copied from shopkit's payment.ts.
 */
export function pickUniqueCode(taken: Set<number>, max: number, random: () => number = Math.random): number | null {
  const start = Math.floor(random() * max) + 1
  for (let i = 0; i < max; i++) {
    const code = ((start - 1 + i) % max) + 1
    if (!taken.has(code)) return code
  }
  return null
}

// Payment settings (/admin/settings/payment). Duitku's keys are settings of their own (settings.ts).
export type BankAccount = { id: number | null; bank: string; name: string; number: string }
export type PaymentSettings = { accounts: BankAccount[]; uniqueCode: boolean; expiryHours: number }
/** Duitku as the payment page shows it: never the key, only whether one is stored. */
export type DuitkuView = { online: boolean; merchantCode: string; mode: 'sandbox' | 'production'; keySaved: boolean; ready: boolean }
export type PaymentSettingsView = PaymentSettings & { mailReady: boolean; duitku: DuitkuView }
export const PAYMENT_LIMITS = { accounts: 10, bank: 40, name: 80, number: 30, minHours: 1, maxHours: 168 } as const
export const BANKS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'BSI', 'CIMB Niaga', 'Permata', 'BTN', 'Danamon', 'Bank Jago', 'SeaBank', 'blu by BCA Digital', 'Jenius']

export function readPaymentSettings(raw: unknown): { ok: true; value: PaymentSettings } | { ok: false; error: string } {
  const r = isRecord(raw) ? raw : {}
  const L = PAYMENT_LIMITS
  const fail = (error: string) => ({ ok: false, error }) as const
  if (!Array.isArray(r.accounts)) return fail('Permintaan tidak valid.')
  if (r.accounts.length > L.accounts) return fail('Maksimal 10 rekening.')
  const accounts: BankAccount[] = []
  for (const [i, a] of r.accounts.entries()) {
    const id = isRecord(a) && Number.isSafeInteger(a.id) ? a.id as number : null
    const bank = isRecord(a) ? text(a.bank) : '', name = isRecord(a) ? text(a.name) : '', number = isRecord(a) ? text(a.number) : ''
    if (!bank || !name || !number) return fail(`Rekening ke-${i + 1}: bank, nomor rekening, dan nama pemilik wajib diisi.`)
    if (bank.length > L.bank || name.length > L.name || number.length > L.number) return fail(`Rekening ke-${i + 1}: isian terlalu panjang.`)
    if (!/^[\d -]+$/.test(number)) return fail(`Rekening ke-${i + 1}: nomor rekening hanya angka, spasi, dan tanda hubung.`)
    accounts.push({ id, bank, name, number })
  }
  const hours = r.expiryHours
  if (!Number.isInteger(hours) || (hours as number) < L.minHours || (hours as number) > L.maxHours) return fail('Batas waktu bayar 1 sampai 168 jam.')
  return { ok: true, value: { accounts, uniqueCode: r.uniqueCode === true, expiryHours: hours as number } }
}

/** A bank account as an order keeps it, so a later change to the settings does not change what the buyer was told. */
export type BankSnapshot = Omit<BankAccount, 'id'>

/** Add-ons with their prices in one line, for emails, the order detail, and the CSV. */
export const addonsText = (addons: OrderAddon[]) => addons.map((a) => `${a.name} (${a.price ? rp(a.price) : 'Gratis'})`).join(', ')

export type OrderItem = { productId: number; code: string; title: string; price: number; quantity: number }
export type OrderEvent = { type: string; detail: string; at: number }

/** An order as the buyer's order page shows it (`/pesanan/:number?s=`): never files or links (SPEC 10). */
export type PublicOrder = {
  number: string; status: OrderStatus; method: PaymentMethod; email: string; items: Omit<OrderItem, 'productId'>[]; addons: OrderAddon[]
  subtotal: number; discount: number; uniqueCode: number; total: number; bank: BankSnapshot | null
  expiresAt: number | null; paidAt: number | null; createdAt: number; successMessage: string
}

/** A row of /admin/pesanan. */
export type OrderRow = {
  number: string; email: string; name: string; title: string; quantity: number; total: number; method: PaymentMethod
  status: OrderStatus; createdAt: number; paidAt: number | null; addons: OrderAddon[]
}
export type OrderList = { items: OrderRow[]; total: number; counts: Record<OrderTab, number>; products: { id: number; title: string }[] }

/** An order's detail for the creator. */
export type OrderDetail = PublicOrder & {
  name: string; phone: string; answers: { label: string; answer: string }[]; voucherCode: string; note: string
  report: (TransferReport & { at: number }) | null; stockShort: number; events: OrderEvent[]
  /** An item's price came from a flash sale. */
  flashSale: boolean
  /** The buyer's newest email about this order (SPEC 27). */
  mail: OrderMail | null
}

export type OrderFilter = { tab: OrderTab; q: string; product: number | null; from: string; to: string; page: number }
export const ORDER_PAGE_SIZE = 50
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Reads /admin/pesanan's filters from its query string (lenient: anything malformed is left out). */
export function readOrderFilter(params: URLSearchParams): OrderFilter {
  const tab = params.get('tab') ?? 'all'
  const product = Number(params.get('product'))
  const page = Number(params.get('page'))
  return {
    tab: Object.hasOwn(ORDER_TABS, tab) ? tab as OrderTab : 'all',
    q: (params.get('q') ?? '').trim().slice(0, 100),
    product: Number.isSafeInteger(product) && product > 0 ? product : null,
    from: DAY.test(params.get('from') ?? '') ? params.get('from')! : '',
    to: DAY.test(params.get('to') ?? '') ? params.get('to')! : '',
    page: Number.isSafeInteger(page) && page > 0 && page < 100_000 ? page : 1,
  }
}

export const ORDER_ACTIONS = ['confirm', 'reject', 'cancel', 'resend'] as const
export type OrderAction = (typeof ORDER_ACTIONS)[number]

/** Which actions the creator may take on an order of this status (SPEC 9, 10). */
export function actionsFor(status: OrderStatus, method: PaymentMethod): OrderAction[] {
  if (status === 'paid') return ['resend']
  if (status === 'reported') return ['confirm', 'reject', 'cancel']
  if (status === 'pending') return method === 'transfer' ? ['confirm', 'resend', 'cancel'] : ['resend', 'cancel']
  // A transfer that arrives after the order expired still makes it paid (SPEC 9).
  if (status === 'expired' && method === 'transfer') return ['confirm']
  return []
}

/** One CSV field: quoted when needed, and a leading formula character neutralised (spreadsheet injection). */
const csvField = (value: string | number) => {
  let s = String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n'
