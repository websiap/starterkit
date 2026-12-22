// Prices a cart from the products' rules. Pure: the cart page asks for it, and the order write will run the same code
// on the same data, so the buyer sees the total the order will have.
import { BUNDLE_KEY, bundlePicksError, bundleTotal, spreadPrice, type BundleRef, type BundleRule } from './bundle'
import type { PreOrder, Product } from './contract'
import { buyerPrice, comboLabel, matches, priceFor, weightFor } from './pricing'
import { lineGrams } from './shipping'

/** `bundle`: the line is one pick of a bundle in this cart (bundle.ts). */
export type CartInputLine = { code: string; combo: number[]; qty: number; bundle?: BundleRef }
export const CART_MAX_LINES = 100

/** `gone`: the product or combination is not sold any more. `sold_out`: no stock. `qty`: the quantity was changed. */
export type LineProblem = 'gone' | 'sold_out' | 'qty' | null

export type PricedLine = Omit<CartInputLine, 'bundle'> & {
  slug: string | null; name: string; variant: string; image: string | null
  price: number; compareAt: number | null; subtotal: number; grams: number
  /** A digital product: weighs nothing, ships nothing; delivered once the order is paid. */
  digital: boolean
  /** Pre Order: the estimate the order will keep; null for ready stock. */
  preorder: PreOrder | null
  /** The bundle this line is a pick of, while the picks still make that bundle; its price is then the bundle's share. */
  bundle: (BundleRef & { name: string }) | null
  /** The most this line may hold now; null without a limit. */
  maxQty: number | null; minQty: number
  problem: LineProblem; message: string | null
}

/** `ready`: something to buy and nothing that must be removed first. Totals leave out `gone` and `sold_out` lines. */
export type PricedCart = { lines: PricedLine[]; subtotal: number; grams: number; count: number; ready: boolean
  /** Every line is a digital product: no address, courier, or shipping cost. */
  digitalOnly: boolean
  /** Some line is pre-order: the order ships once it is ready, and Bayar di Tempat is not offered. */
  preorder: boolean }

export function parseCartLines(value: unknown): CartInputLine[] | null {
  const lines = value && typeof value === 'object' ? (value as { lines?: unknown }).lines : undefined
  if (!Array.isArray(lines) || lines.length > CART_MAX_LINES) return null
  const parsed: CartInputLine[] = []
  for (const line of lines) {
    if (!line || typeof line !== 'object') return null
    const { code, combo, qty, bundle } = line as Record<string, unknown>
    if (typeof code !== 'string' || code.length > 40 || !Array.isArray(combo) || combo.length > 3 || !combo.every((ref) => Number.isInteger(ref))) return null
    if (!Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > 100_000) return null
    let ref: BundleRef | undefined
    if (bundle !== undefined && bundle !== null) {
      const b = bundle as Record<string, unknown>
      if (typeof b !== 'object' || typeof b.code !== 'string' || b.code.length > 40 || typeof b.key !== 'string' || !BUNDLE_KEY.test(b.key) || !Number.isInteger(b.group) || (b.group as number) < 0 || (b.group as number) > 20) return null
      ref = { code: b.code, key: b.key, group: b.group as number }
    }
    parsed.push({ code, combo: combo as number[], qty: qty as number, ...(ref ? { bundle: ref } : {}) })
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

export function priceCart(find: (code: string) => Product | null, input: CartInputLine[], resellerGroup: number | null = null, findBundle: (code: string) => BundleRule | null = () => null, tierQty: TierQty = (line) => line.qty): PricedCart {
  let lines = priceLines(find, input, resellerGroup, tierQty)
  const even = evenBundles(input, lines, findBundle)
  if (even) {
    // Priced again, not just relabelled: the quantity decides wholesale prices, weight, and the stock other lines get.
    lines = priceLines(find, even, resellerGroup, tierQty).map((line, i) => (line.qty === input[i]!.qty || line.problem ? line
      : { ...line, problem: 'qty', message: `Jumlah paket disesuaikan menjadi ${line.qty}.` }))
  }
  priceBundles(lines, findBundle)
  const buyable = lines.filter((line) => line.problem !== 'gone' && line.problem !== 'sold_out')
  return {
    lines,
    subtotal: buyable.reduce((sum, line) => sum + line.subtotal, 0),
    grams: buyable.reduce((sum, line) => sum + line.grams, 0),
    count: buyable.reduce((sum, line) => sum + line.qty, 0),
    ready: buyable.length > 0 && buyable.length === lines.length,
    digitalOnly: buyable.length > 0 && buyable.every((line) => line.digital),
    preorder: buyable.some((line) => line.preorder),
  }
}

/** The quantity a line's wholesale price goes by: its own, or a PO commitment's when it is paid in several orders. */
type TierQty = (line: CartInputLine) => number

function priceLines(find: (code: string) => Product | null, input: CartInputLine[], resellerGroup: number | null, tierQty: TierQty): PricedLine[] {
  const used = new Map<string, number>()
  return input.map((line): PricedLine => {
    const product = find(line.code)
    const empty = { ...line, slug: null, name: 'Produk tidak tersedia', variant: '', image: null, price: 0, compareAt: null, subtotal: 0, grams: 0, maxQty: null, minQty: 1, digital: false, preorder: null,
      bundle: line.bundle ? { ...line.bundle, name: '' } : null }
    if (!product || product.visibility === 'hidden') return { ...empty, problem: 'gone', message: 'Produk ini tidak lagi dijual.' }
    const base = { ...empty, slug: product.slug, name: product.name, image: product.images[0] ?? null, minQty: product.minQty, digital: !!product.digital, preorder: product.preorder ?? null }
    if (!validCombo(product, line.combo) || !priceFor(product.priceRules, line.combo)) return { ...base, problem: 'gone', message: 'Variasi ini tidak lagi tersedia.' }
    const variant = comboLabel(product.groups, line.combo)
    const limited = product.trackStock && !product.allowBackorder
    const ruleIndex = product.stockRules.findIndex((rule) => matches(rule.opts, line.combo))
    const key = `${product.code}:${ruleIndex}`
    const left = limited ? Math.max(0, (ruleIndex < 0 ? 0 : product.stockRules[ruleIndex]!.stock) - (used.get(key) ?? 0)) : Infinity
    if (left <= 0) return { ...base, variant, problem: 'sold_out', message: product.preorder ? 'Kuota pre-order habis.' : 'Stok habis.' }
    const max = Math.min(product.maxQty ?? Infinity, left)
    let qty = line.qty
    let message: string | null = null
    if (qty > max) { qty = max; message = max === left ? `Jumlah disesuaikan, ${product.preorder ? 'kuota' : 'stok'} tersisa ${left}.` : `Maksimal pembelian ${max}.` }
    if (qty < product.minQty) {
      if (product.minQty > max) return { ...base, variant, problem: 'sold_out', message: `Stok tidak cukup untuk pembelian minimal ${product.minQty}.` }
      qty = product.minQty
      message = `Minimal pembelian ${product.minQty}.`
    }
    if (limited) used.set(key, (used.get(key) ?? 0) + qty)
    const rule = buyerPrice(product.priceRules, memberRules(product, resellerGroup), line.combo, Math.max(qty, tierQty(line)))!
    return {
      ...base, variant, qty, price: rule.price, compareAt: rule.compareAt, subtotal: rule.price * qty,
      grams: product.digital ? 0 : lineGrams(weightFor(product.weightRules, line.combo) ?? 0, product, qty),
      maxQty: Number.isFinite(max) ? max : null, problem: message ? 'qty' : null, message,
    }
  })
}

const dead = (line: PricedLine) => line.problem === 'gone' || line.problem === 'sold_out'

/** The priced lines of each bundle instance (same bundle, same key), as indexes into `lines`. */
function bundleInstances(lines: PricedLine[]): number[][] {
  const instances = new Map<string, number[]>()
  lines.forEach((line, i) => {
    if (!line.bundle) return
    const id = `${line.bundle.code}:${line.bundle.key}`
    instances.set(id, [...instances.get(id) ?? [], i])
  })
  return [...instances.values()]
}

const picksError = (rule: BundleRule | null, picks: PricedLine[]) => !rule ? 'Paket ini tidak lagi dijual: harga normal.'
  : bundlePicksError(rule, picks.map((p) => ({ group: p.bundle!.group, code: p.code }))) && 'Isi paket berubah: harga normal.'

/** The cart with each bundle's picks at one quantity: the least any pick allows, but at least every pick's minimum. Null when nothing changes. */
function evenBundles(input: CartInputLine[], lines: PricedLine[], findBundle: (code: string) => BundleRule | null): CartInputLine[] | null {
  const qty = new Map<number, number>()
  for (const indexes of bundleInstances(lines)) {
    const picks = indexes.map((i) => lines[i]!)
    if (picks.every((p) => p.qty === picks[0]!.qty) || picks.some(dead) || picksError(findBundle(picks[0]!.bundle!.code), picks)) continue
    const target = Math.max(Math.min(...picks.map((p) => p.qty)), ...picks.map((p) => p.minQty))
    for (const i of indexes) qty.set(i, target)
  }
  return qty.size ? input.map((line, i) => ({ ...line, qty: qty.get(i) ?? line.qty })) : null
}

/**
 * Bundles in a priced cart, in place. The lines of one bundle instance (same key) must still make the bundle: a valid
 * pick per group, every required group, one quantity. Then they share the bundle's price (`compareAt` keeps their own
 * price when the bundle is cheaper). An instance whose bundle is gone or whose picks no longer fit is sold at normal
 * prices, with a note; one with a pick sold out or gone, or without one quantity every pick allows, is sold out as a whole.
 */
function priceBundles(lines: PricedLine[], findBundle: (code: string) => BundleRule | null) {
  for (const indexes of bundleInstances(lines)) {
    const picks = indexes.map((i) => lines[i]!)
    const rule = findBundle(picks[0]!.bundle!.code)
    const error = picksError(rule, picks)
    if (!rule || error) {
      for (const p of picks) { p.bundle = null; if (!dead(p)) { p.problem = 'qty'; p.message = error } }
      continue
    }
    for (const p of picks) p.bundle = { ...p.bundle!, name: rule.name }
    const uneven = picks.some((p) => p.qty !== picks[0]!.qty)
    if (uneven || picks.some(dead)) {
      for (const p of picks) if (!dead(p)) { p.problem = 'sold_out'; p.message = uneven ? 'Stok isi paket tidak cukup.' : 'Salah satu isi paket tidak tersedia.' }
      continue
    }
    const shares = spreadPrice(picks.map((p) => p.price), bundleTotal(rule.priceType, rule.priceValue, picks.reduce((sum, p) => sum + p.price, 0)))
    picks.forEach((p, i) => {
      const share = shares[i]!
      if (share < p.price) p.compareAt = Math.max(p.compareAt ?? 0, p.price)
      p.price = share
      p.subtotal = share * p.qty
    })
  }
}
