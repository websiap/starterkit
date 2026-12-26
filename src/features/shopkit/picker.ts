// The storefront's variation picker: what a buyer may choose and what it costs. Pure, shared by the product page's
// island and its tests; the server re-prices every cart and order with pricing.ts, so this only shapes the screen.
import type { PreOrder } from './contract'
import { comboOf } from './checkout-link'
import type { ReviewTotal } from './review'
import { buyerPrice, combinations, matches, priceFor, type Combo, type Group, type Opts, type PriceRule, type ResellerRule } from './pricing'

/** What the product page sends the browser: no cost prices or SKUs. `stock` keeps the rules' order (first match wins). */
export type Buyable = {
  groups: Group[]
  priceRules: Omit<PriceRule, 'cost'>[]
  /** The signed-in reseller member's group prices; empty for everyone else. */
  resellerRules: Omit<ResellerRule, 'groupId'>[]
  stock: { opts: Opts; stock: number }[]
  trackStock: boolean
  allowBackorder: boolean
}

export type Selection = {
  /** Set once every group has a choice. */
  combo: Combo | null
  /** Price range of the combinations still possible, for one item. */
  min: number | null
  max: number | null
  price?: number
  compareAt?: number | null
  /** Null when stock is not tracked. */
  stock?: number | null
  buyable?: boolean
}

export const stockOf = (product: Pick<Buyable, 'stock'>, combo: Combo) => product.stock.find((rule) => matches(rule.opts, combo))?.stock ?? 0

/** A combination can be bought: it has a price, and stock unless stock is not tracked or backorders are allowed. */
const available = (product: Buyable, combo: Combo) =>
  !!priceFor(product.priceRules, combo) && (!product.trackStock || product.allowBackorder || stockOf(product, combo) > 0)

const fits = (chosen: (number | null)[], combo: Combo) => chosen.every((ref, i) => ref === null || ref === combo[i])

export function selection(product: Buyable, chosen: (number | null)[], qty: number): Selection {
  const combos = combinations(product.groups).filter((combo) => fits(chosen, combo))
  const prices = combos.map((combo) => buyerPrice(product.priceRules, product.resellerRules, combo)?.price).filter((p): p is number => p !== undefined)
  const range = { min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null }
  if (chosen.length !== product.groups.length || chosen.some((ref) => ref === null)) return { combo: null, ...range }
  const combo = chosen as Combo
  const rule = buyerPrice(product.priceRules, product.resellerRules, combo, Math.max(1, qty))
  const stock = product.trackStock ? stockOf(product, combo) : null
  return { combo, ...range, price: rule?.price, compareAt: rule?.compareAt ?? null, stock, buyable: available(product, combo) }
}

/**
 * What is chosen when the product page opens: the combination of its address (`?v=0:2,1:5`, as in checkout links and the
 * product feed) when it exists, else the only option of each group that has just one.
 */
export function startChoice(groups: Group[], v = ''): (number | null)[] {
  const combo = v ? comboOf(v) : null
  if (combo?.length === groups.length && combo.every((ref, i) => groups[i]!.options.some((o) => o.ref === ref))) return combo
  return groups.map((g) => (g.options.length === 1 ? g.options[0]!.ref : null))
}

/** Whether option `ref` of group `group` leads to a combination that can be bought, given the other groups' choices. */
export function optionAvailable(product: Buyable, chosen: (number | null)[], group: number, ref: number): boolean {
  const others = product.groups.map((_, i) => (i === group ? ref : chosen[i] ?? null))
  return combinations(product.groups).some((combo) => fits(others, combo) && available(product, combo))
}

/** A product in a storefront list. `compareAt` is the harga coret of the lowest price, when it has one. */
export type StoreCard = { slug: string; name: string; image: string | null; priceMin: number | null; priceMax: number | null; compareAt: number | null; soldOut: boolean
  /** Pre Order estimate; null for ready stock or while the store does not offer Pre Order. */
  preorder: PreOrder | null
  /** Its shown reviews; null without one, or while Rating & Review is off. */
  rating: ReviewTotal | null }

/** The product page's data for the island (the description is rendered on the server). */
export type StoreProduct = Buyable & { code: string; slug: string; name: string; images: string[]; minQty: number; maxQty: number | null; wholesale: boolean; preorder: PreOrder | null }
