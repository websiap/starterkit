// Berdu's product model: up to three variation groups, and ordered rules for price, stock, and weight. A rule names,
// per group, one option (by its `ref`) or `null` for "Apa Saja". "Kondisi teratas yang pertama kali sesuai adalah
// yang akan digunakan": the first matching rule from the top wins. Wholesale price tiers (`minQty`) refine that: the
// highest tier the quantity reaches wins, ties go to the rule nearer the top. Pure: the server, the admin form, and
// the storefront all use these functions, so a price is never computed two ways.

export type Opts = (number | null)[]
export type Combo = number[]
export type Group = { name: string; options: { ref: number; name: string }[] }
export type PriceRule = { opts: Opts; minQty: number; price: number; compareAt: number | null; cost: number | null }
export type StockRule = { id?: number; opts: Opts; sku: string; stock: number }
export type WeightRule = { opts: Opts; grams: number }
/** A reseller group's price (product tab Reseller), the same ordered-rule model as Harga. */
export type ResellerRule = { groupId: number; opts: Opts; minQty: number; price: number }

export const matches = (opts: Opts, combo: Combo) => opts.every((ref, i) => ref === null || ref === combo[i])

/** Every combination of one option per group, in group and option order. One empty combination without groups. */
export function combinations(groups: Group[]): Combo[] {
  return groups.reduce<Combo[]>((combos, group) => combos.flatMap((combo) => group.options.map((option) => [...combo, option.ref])), [[]])
}

export function priceFor<R extends Pick<PriceRule, 'opts' | 'minQty'>>(rules: R[], combo: Combo, qty = 1): R | null {
  let best: R | null = null
  for (const rule of rules) {
    if (rule.minQty <= qty && matches(rule.opts, combo) && (!best || rule.minQty > best.minQty)) best = rule
  }
  return best
}

/**
 * The price a buyer pays: a reseller member's group rule when one matches (`reseller` holds only that group's rules),
 * else the normal rule. A combination without a normal price is not sold. Under a reseller price the normal price
 * shows as the harga coret; the cost stays the normal rule's.
 */
export function buyerPrice<N extends Pick<PriceRule, 'opts' | 'minQty' | 'price' | 'compareAt'> & { cost?: number | null }>(
  normal: N[], reseller: Pick<ResellerRule, 'opts' | 'minQty' | 'price'>[], combo: Combo, qty = 1,
): { price: number; compareAt: number | null; cost: number | null } | null {
  const rule = priceFor(normal, combo, qty)
  if (!rule) return null
  const member = reseller.length ? priceFor(reseller, combo, qty) : null
  if (!member) return { price: rule.price, compareAt: rule.compareAt, cost: rule.cost ?? null }
  const before = Math.max(rule.price, rule.compareAt ?? 0)
  return { price: member.price, compareAt: before > member.price ? before : null, cost: rule.cost ?? null }
}

/** The index of the stock rule that holds this combination's stock. Several combinations may share one. */
export function stockRuleFor(rules: StockRule[], combo: Combo): number | null {
  const index = rules.findIndex((rule) => matches(rule.opts, combo))
  return index < 0 ? null : index
}

export function weightFor(rules: WeightRule[], combo: Combo): number | null {
  return rules.find((rule) => matches(rule.opts, combo))?.grams ?? null
}

const optionName = (group: Group | undefined, ref: number | undefined) => group?.options.find((option) => option.ref === ref)?.name ?? '?'

/** "M, Hitam" for a combination; empty without groups. */
export const comboLabel = (groups: Group[], combo: Combo) => combo.map((ref, i) => optionName(groups[i], ref)).join(', ')

/** "L / *" for a rule, as Berdu writes them; "*" without groups. */
export const ruleLabel = (groups: Group[], opts: Opts) => opts.length ? opts.map((ref, i) => ref === null ? '*' : optionName(groups[i], ref)).join(' / ') : '*'

export type ComboSummary = {
  combo: Combo
  label: string
  price: number | null
  compareAt: number | null
  cost: number | null
  stockRule: number | null
  stock: number | null
  sku: string
  grams: number | null
}

export type ProductRules = { groups: Group[]; priceRules: PriceRule[]; stockRules: StockRule[]; weightRules: WeightRule[]; trackStock: boolean }

/** What each combination resolves to at quantity 1, the price range, and how many combinations each kind misses. */
export function summarize(product: ProductRules) {
  const combos: ComboSummary[] = combinations(product.groups).map((combo) => {
    const price = priceFor(product.priceRules, combo)
    const stockRule = product.trackStock ? stockRuleFor(product.stockRules, combo) : null
    const stock = stockRule === null ? null : product.stockRules[stockRule]!
    return {
      combo,
      label: comboLabel(product.groups, combo),
      price: price?.price ?? null,
      compareAt: price?.compareAt ?? null,
      cost: price?.cost ?? null,
      stockRule,
      stock: stock?.stock ?? null,
      sku: stock?.sku ?? '',
      grams: weightFor(product.weightRules, combo),
    }
  })
  const prices = combos.flatMap((c) => (c.price === null ? [] : [c.price]))
  return {
    combos,
    priceRange: prices.length ? [Math.min(...prices), Math.max(...prices)] as [number, number] : null,
    uncovered: {
      price: combos.filter((c) => c.price === null).length,
      stock: product.trackStock ? combos.filter((c) => c.stockRule === null).length : 0,
      weight: combos.filter((c) => c.grams === null).length,
    },
  }
}
