// Diskon (pure): which discounts a cart gets and how much, as Berdu's seven types and conditions. The order write
// and the checkout preview call it with the same facts, so the buyer sees what the order will charge.
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from './payment'
import { rupiah } from './format'

export type DiscountType = 'amount' | 'percent' | 'per_item' | 'free_product' | 'free_shipping' | 'shipping_amount' | 'shipping_percent'
export const DISCOUNT_TYPE_LABELS: Record<DiscountType, string> = {
  amount: 'Potongan Harga', percent: '% Diskon Produk', per_item: 'Potongan Harga per Produk', free_product: 'Dapat produk gratis',
  free_shipping: 'Gratis Ongkir', shipping_amount: 'Potongan Ongkir', shipping_percent: '% Ongkir',
}
export const SHIPPING_TYPES: DiscountType[] = ['free_shipping', 'shipping_amount', 'shipping_percent']

export type FreeProduct = { code: string; combo: number[]; qty: number }

export type Discount = {
  id: number
  name: string
  type: DiscountType
  /** Rupiah for amounts, 0–100 for percentages; unused for free products and Gratis Ongkir. */
  value: number
  /** The most a percentage (or Gratis Ongkir) takes off; null for no limit. */
  maxAmount: number | null
  freeProduct: FreeProduct | null
  // Batasi dengan Kondisi. Empty lists mean no limit.
  minTotal: number | null
  minQty: number | null
  payment: PaymentMethod | null
  customerIds: number[]
  groupIds: number[]
  productIds: number[]
  catalogIds: number[]
  categoryIds: number[]
  startsAt: number | null
  endsAt: number | null
  /** Kode Kupon, uppercase; '' for an automatic discount. */
  code: string
  maxUses: number | null
  maxPerCustomer: number | null
  /** Can be combined with other discounts. */
  stackable: boolean
  active: boolean
  /** Affiliate coupon: typed as `CODE<sep>AFFILIATE`, never offered in checkout choices or applied alone. */
  affiliate?: boolean
}

export type DiscountLine = { productId: number; categoryId: number | null; catalogIds: number[]; price: number; qty: number }
export type DiscountContext = {
  lines: DiscountLine[]
  /** Null while it is not known (no kecamatan yet, or Menunggu Ongkir): shipping discounts take nothing. */
  shippingCost: number | null
  payment: PaymentMethod | null
  customerId: number | null
  groupId: number | null
  now: number
  /** Orders that used each discount: all of them, and this buyer's. */
  used: Record<number, { total: number; customer: number }>
}

export type AppliedDiscount = { id: number; name: string; code: string; type: DiscountType; amount: number; shipping: boolean }
export type DiscountResult = {
  applied: AppliedDiscount[]
  /** Taken off the products and off the shipping cost, each at most what it costs. */
  products: number
  shipping: number
  free: FreeProduct[]
  /** The typed coupon and why it does not apply (null when it does, or none was typed). */
  coupon: { code: string; error: string | null } | null
}

const normalize = (code: string) => code.trim().toUpperCase()

const eligibleLines = (d: Discount, ctx: DiscountContext) =>
  !d.productIds.length && !d.catalogIds.length && !d.categoryIds.length ? ctx.lines
    : ctx.lines.filter((l) => d.productIds.includes(l.productId) || (l.categoryId !== null && d.categoryIds.includes(l.categoryId)) || l.catalogIds.some((c) => d.catalogIds.includes(c)))

/** Why this cart cannot have the discount, in the buyer's words; null when it can. */
export function whyNot(d: Discount, ctx: DiscountContext): string | null {
  if (!d.active || (d.endsAt !== null && ctx.now > d.endsAt)) return 'Kupon ini sudah tidak berlaku.'
  if (d.startsAt !== null && ctx.now < d.startsAt) return 'Kupon ini belum berlaku.'
  const used = ctx.used[d.id] ?? { total: 0, customer: 0 }
  if (d.maxUses !== null && used.total >= d.maxUses) return 'Kuota kupon ini sudah habis.'
  if (d.maxPerCustomer !== null && used.customer >= d.maxPerCustomer) return 'Kamu sudah memakai kupon ini.'
  if ((d.customerIds.length || d.groupIds.length)
    && !(ctx.customerId !== null && d.customerIds.includes(ctx.customerId)) && !(ctx.groupId !== null && d.groupIds.includes(ctx.groupId))) {
    return ctx.customerId === null ? 'Masuk ke akun untuk memakai kupon ini.' : 'Kupon ini khusus untuk pelanggan tertentu.'
  }
  const lines = eligibleLines(d, ctx)
  if (!lines.length) return 'Kupon ini tidak berlaku untuk produk di keranjang.'
  const total = ctx.lines.reduce((sum, l) => sum + l.price * l.qty, 0)
  if (d.minTotal !== null && total < d.minTotal) return `Kupon ini berlaku untuk pembelian minimal ${rupiah(d.minTotal)}.`
  if (d.minQty !== null && lines.reduce((sum, l) => sum + l.qty, 0) < d.minQty) return `Kupon ini berlaku untuk minimal ${d.minQty} barang.`
  if (d.payment !== null && ctx.payment !== d.payment) return `Kupon ini hanya untuk pembayaran ${PAYMENT_METHOD_LABELS[d.payment]}.`
  return null
}

/** What one discount takes off, on its own. */
function amountOf(d: Discount, ctx: DiscountContext): number {
  const capped = (value: number) => (d.maxAmount === null ? value : Math.min(value, d.maxAmount))
  if (SHIPPING_TYPES.includes(d.type)) {
    const cost = ctx.shippingCost ?? 0
    if (d.type === 'free_shipping') return capped(cost)
    if (d.type === 'shipping_amount') return Math.min(d.value, cost)
    return Math.min(cost, capped(Math.round((cost * d.value) / 100)))
  }
  const lines = eligibleLines(d, ctx)
  const base = lines.reduce((sum, l) => sum + l.price * l.qty, 0)
  if (d.type === 'amount') return Math.min(d.value, base)
  if (d.type === 'percent') return Math.min(base, capped(Math.round((base * d.value) / 100)))
  if (d.type === 'per_item') return lines.reduce((sum, l) => sum + Math.min(d.value, l.price) * l.qty, 0)
  return 0 // free_product: the product is added at no cost
}

function total(set: Discount[], ctx: DiscountContext, couponCodeOverride?: Map<number, string>): Omit<DiscountResult, 'coupon'> {
  const subtotal = ctx.lines.reduce((sum, l) => sum + l.price * l.qty, 0)
  const cost = ctx.shippingCost ?? 0
  let products = 0, shipping = 0
  const applied: AppliedDiscount[] = []
  for (const d of set) {
    const isShipping = SHIPPING_TYPES.includes(d.type)
    const room = isShipping ? cost - shipping : subtotal - products
    const amount = Math.max(0, Math.min(amountOf(d, ctx), room))
    if (isShipping) shipping += amount; else products += amount
    applied.push({ id: d.id, name: d.name, code: couponCodeOverride?.get(d.id) ?? d.code, type: d.type, amount, shipping: isShipping })
  }
  return { applied, products, shipping, free: set.flatMap((d) => (d.type === 'free_product' && d.freeProduct ? [d.freeProduct] : [])) }
}

export type AffiliateCouponLookup = {
  /** True for PO List checkouts, where affiliate coupons are refused while the program is on. */
  po?: boolean
  /** Resolves the store's affiliate settings only when an affiliate coupon is actually encountered. */
  resolve: (affCode: string) =>
    | { ok: true; separator: string }
    | { ok: false; error: string }
  /** Active separator if affiliate program is on; null when off. */
  config: () => { enabled: boolean; separator: string }
}

/**
 * Every automatic discount the cart meets, plus the typed coupon (one per order). A discount that does not stack
 * stands alone: a coupon like that drops the automatic ones; without a coupon, the better of all stackable automatic
 * discounts or the best single one that does not stack.
 *
 * Exact coupon text always wins over splitting an affiliate coupon. Affiliate coupons never apply automatically or
 * turn into ordinary coupons when the affiliate program is off.
 */
export function applyDiscounts(
  discounts: Discount[],
  ctx: DiscountContext,
  couponInput: string,
  affiliate?: AffiliateCouponLookup,
): DiscountResult {
  const typed = normalize(couponInput)
  let coupon: DiscountResult['coupon'] = null
  let chosen: Discount | null = null
  const couponCodeOverride = new Map<number, string>()
  if (typed) {
    const exact = discounts.find((d) => d.code !== '' && d.code === typed)
    if (exact && !exact.affiliate) {
      const error = whyNot(exact, ctx)
      coupon = { code: exact.code, error }
      if (!error) chosen = exact
    } else if (exact?.affiliate) {
      const on = affiliate?.config().enabled ?? false
      coupon = { code: exact.code, error: !on ? 'Kode kupon tidak ditemukan.' : affiliate?.po ? 'Kupon afiliasi tidak berlaku untuk PO List.' : 'Kupon ini dipakai bersama kode afiliasi.' }
    } else {
      const cfg = affiliate?.config()
      const idx = cfg?.enabled ? typed.lastIndexOf(cfg.separator) : -1
      const baseCode = idx > 0 && idx < typed.length - 1 ? typed.slice(0, idx) : ''
      const affCode = idx > 0 && idx < typed.length - 1 ? typed.slice(idx + cfg!.separator.length) : ''
      const affDiscount = baseCode ? discounts.find((d) => d.code !== '' && d.affiliate && d.code === baseCode) : undefined
      if (affDiscount && affiliate) {
        if (affiliate.po) {
          coupon = { code: typed, error: 'Kupon afiliasi tidak berlaku untuk PO List.' }
        } else {
          const checked = affiliate.resolve(affCode)
          if (!checked.ok) {
            coupon = { code: typed, error: checked.error }
          } else {
            const error = whyNot(affDiscount, ctx)
            coupon = { code: typed, error }
            if (!error) {
              chosen = affDiscount
              couponCodeOverride.set(affDiscount.id, typed)
            }
          }
        }
      } else {
        coupon = { code: typed, error: 'Kode kupon tidak ditemukan.' }
      }
    }
  }
  const automatic = discounts.filter((d) => d.code === '' && !d.affiliate && whyNot(d, ctx) === null)
  const stackable = automatic.filter((d) => d.stackable)
  if (chosen) return { ...total(chosen.stackable ? [...stackable, chosen] : [chosen], ctx, couponCodeOverride), coupon }
  const worth = (r: Omit<DiscountResult, 'coupon'>) => r.products + r.shipping
  let best = total(stackable, ctx)
  for (const alone of automatic.filter((d) => !d.stackable)) {
    const option = total([alone], ctx)
    if (worth(option) > worth(best) || (best.applied.length === 0 && option.applied.length > 0)) best = option
  }
  return { ...best, coupon }
}

/** Coupons this cart meets now, for the checkout's list to pick from. Affiliate coupons are never offered. */
export function couponChoices(discounts: Discount[], ctx: DiscountContext): Discount[] {
  return discounts.filter((d) => d.code !== '' && !d.affiliate && whyNot(d, ctx) === null)
}
