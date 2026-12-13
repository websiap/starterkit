// Prices a cart from the products' rules. Pure: the cart page asks for it, and the order write will run the same code
// on the same data, so the buyer sees the total the order will have.
import type { Product } from './contract'
import { buyerPrice, comboLabel, matches, priceFor, weightFor } from './pricing'
import { lineGrams } from './shipping'

export type CartInputLine = { code: string; combo: number[]; qty: number }
export const CART_MAX_LINES = 100

/** `gone`: the product or combination is not sold any more. `sold_out`: no stock. `qty`: the quantity was changed. */
export type LineProblem = 'gone' | 'sold_out' | 'qty' | null

export type PricedLine = CartInputLine & {
  slug: string | null; name: string; variant: string; image: string | null
  price: number; compareAt: number | null; subtotal: number; grams: number
  /** A digital product: weighs nothing, ships nothing; delivered once the order is paid. */
  digital: boolean
  /** The most this line may hold now; null without a limit. */
  maxQty: number | null; minQty: number
  problem: LineProblem; message: string | null
}

/** `ready`: something to buy and nothing that must be removed first. Totals leave out `gone` and `sold_out` lines. */
export type PricedCart = { lines: PricedLine[]; subtotal: number; grams: number; count: number; ready: boolean
  /** Every line is a digital product: no address, courier, or shipping cost. */
  digitalOnly: boolean }

export function parseCartLines(value: unknown): CartInputLine[] | null {
  const lines = value && typeof value === 'object' ? (value as { lines?: unknown }).lines : undefined
  if (!Array.isArray(lines) || lines.length > CART_MAX_LINES) return null
  const parsed: CartInputLine[] = []
  for (const line of lines) {
    if (!line || typeof line !== 'object') return null
    const { code, combo, qty } = line as Record<string, unknown>
    if (typeof code !== 'string' || code.length > 40 || !Array.isArray(combo) || combo.length > 3 || !combo.every((ref) => Number.isInteger(ref))) return null
    if (!Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > 100_000) return null
    parsed.push({ code, combo: combo as number[], qty: qty as number })
  }
  return parsed
}

export const validCombo = (product: Product, combo: number[]) =>
  combo.length === product.groups.length && combo.every((ref, i) => product.groups[i]!.options.some((option) => option.ref === ref))

/**
 * Prices lines in order. Lines whose combinations share a stock rule share its stock: an earlier line takes first.
 * Hidden products count as gone; `link` products can be bought. A reseller member (`resellerGroup`) pays its group's prices.
 */
export const memberRules = (product: Pick<Product, 'resellerRules'>, group: number | null) => group === null ? [] : product.resellerRules.filter((r) => r.groupId === group)

export function priceCart(find: (code: string) => Product | null, input: CartInputLine[], resellerGroup: number | null = null): PricedCart {
  const used = new Map<string, number>()
  const lines = input.map((line): PricedLine => {
    const product = find(line.code)
    const empty = { ...line, slug: null, name: 'Produk tidak tersedia', variant: '', image: null, price: 0, compareAt: null, subtotal: 0, grams: 0, maxQty: null, minQty: 1, digital: false }
    if (!product || product.visibility === 'hidden') return { ...empty, problem: 'gone', message: 'Produk ini tidak lagi dijual.' }
    const base = { ...empty, slug: product.slug, name: product.name, image: product.images[0] ?? null, minQty: product.minQty, digital: !!product.digital }
    if (!validCombo(product, line.combo) || !priceFor(product.priceRules, line.combo)) return { ...base, problem: 'gone', message: 'Variasi ini tidak lagi tersedia.' }
    const variant = comboLabel(product.groups, line.combo)
    const limited = product.trackStock && !product.allowBackorder
    const ruleIndex = product.stockRules.findIndex((rule) => matches(rule.opts, line.combo))
    const key = `${product.code}:${ruleIndex}`
    const left = limited ? Math.max(0, (ruleIndex < 0 ? 0 : product.stockRules[ruleIndex]!.stock) - (used.get(key) ?? 0)) : Infinity
    if (left <= 0) return { ...base, variant, problem: 'sold_out', message: 'Stok habis.' }
    const max = Math.min(product.maxQty ?? Infinity, left)
    let qty = line.qty
    let message: string | null = null
    if (qty > max) { qty = max; message = max === left ? `Jumlah disesuaikan, stok tersisa ${left}.` : `Maksimal pembelian ${max}.` }
    if (qty < product.minQty) {
      if (product.minQty > max) return { ...base, variant, problem: 'sold_out', message: `Stok tidak cukup untuk pembelian minimal ${product.minQty}.` }
      qty = product.minQty
      message = `Minimal pembelian ${product.minQty}.`
    }
    if (limited) used.set(key, (used.get(key) ?? 0) + qty)
    const rule = buyerPrice(product.priceRules, memberRules(product, resellerGroup), line.combo, qty)!
    return {
      ...base, variant, qty, price: rule.price, compareAt: rule.compareAt, subtotal: rule.price * qty,
      grams: product.digital ? 0 : lineGrams(weightFor(product.weightRules, line.combo) ?? 0, product, qty),
      maxQty: Number.isFinite(max) ? max : null, problem: message ? 'qty' : null, message,
    }
  })
  const buyable = lines.filter((line) => line.problem !== 'gone' && line.problem !== 'sold_out')
  return {
    lines,
    subtotal: buyable.reduce((sum, line) => sum + line.subtotal, 0),
    grams: buyable.reduce((sum, line) => sum + line.grams, 0),
    count: buyable.reduce((sum, line) => sum + line.qty, 0),
    ready: buyable.length > 0 && buyable.length === lines.length,
    digitalOnly: buyable.length > 0 && buyable.every((line) => line.digital),
  }
}
