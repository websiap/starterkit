// State of the admin product form, as pure functions (the page keeps a Draft and replaces it). A draft is a
// ProductInput whose numbers may still be blank (null) while the staff types. The server checks the real input.
import type { Product, ProductInput } from './contract'
import type { Opts, PriceRule, ProductRules, StockRule, WeightRule } from './pricing'

export type DraftPrice = { opts: Opts; minQty: number | null; price: number | null; compareAt: number | null; cost: number | null }
export type DraftStock = { id?: number; opts: Opts; sku: string; stock: number | null }
export type DraftWeight = { opts: Opts; grams: number | null }
export type DraftReseller = { groupId: number; opts: Opts; minQty: number | null; price: number | null }
/** Pre Order while typing: the days may be blank. */
export type DraftPreOrder = { days: number | null; date?: undefined } | { date: string; days?: undefined }
export type Draft = Omit<ProductInput, 'minQty' | 'priceRules' | 'resellerRules' | 'stockRules' | 'weightRules' | 'preorder'> & {
  minQty: number | null
  preorder?: DraftPreOrder | null
  priceRules: DraftPrice[]
  resellerRules: DraftReseller[]
  stockRules: DraftStock[]
  weightRules: DraftWeight[]
}
export type RuleKind = 'price' | 'stock' | 'weight'

const anyOpts = (draft: Pick<Draft, 'groups'>): Opts => draft.groups.map(() => null)
export const blankPrice = (opts: Opts, minQty = 1): DraftPrice => ({ opts, minQty, price: null, compareAt: null, cost: null })
export const blankStock = (opts: Opts): DraftStock => ({ opts, sku: '', stock: 0 })
export const blankWeight = (opts: Opts): DraftWeight => ({ opts, grams: null })
export const blankReseller = (groupId: number, opts: Opts, minQty = 1): DraftReseller => ({ groupId, opts, minQty, price: null })

export function emptyDraft(): Draft {
  return {
    name: '', description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null,
    trackStock: true, allowBackorder: false, length: null, width: null, height: null,
    varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '', seoHidden: false, specTableId: null, digital: false, digitalFiles: [], digitalNote: '', preorder: null,
    groups: [], priceRules: [blankPrice([])], resellerRules: [], stockRules: [blankStock([])], weightRules: [blankWeight([])],
  }
}

export function draftOf(product: Product): Draft {
  const { id: _id, code: _code, createdAt: _c, updatedAt: _u, archivedAt: _a, ...input } = product
  return structuredClone(input)
}

/** Adds a group with the given options (refs 1, 2, …); every rule gets "Apa Saja" for it. */
export function addGroup(draft: Draft, name: string, options: string[] = ['']): Draft {
  const widen = <T extends { opts: Opts }>(rule: T): T => ({ ...rule, opts: [...rule.opts, null] })
  return {
    ...draft,
    groups: [...draft.groups, { name, options: options.map((option, i) => ({ ref: i + 1, name: option })) }],
    priceRules: draft.priceRules.map(widen), resellerRules: draft.resellerRules.map(widen), stockRules: draft.stockRules.map(widen), weightRules: draft.weightRules.map(widen),
  }
}

const VARY_KEYS = { price: 'varyPrice', stock: 'varyStock', weight: 'varyWeight' } as const

export function removeGroup(draft: Draft, index: number): Draft {
  const narrow = <T extends { opts: Opts }>(rule: T): T => ({ ...rule, opts: rule.opts.filter((_, i) => i !== index) })
  const groups = draft.groups.filter((_, i) => i !== index)
  const next: Draft = {
    ...draft,
    groups,
    priceRules: draft.priceRules.map(narrow), resellerRules: draft.resellerRules.map(narrow), stockRules: draft.stockRules.map(narrow), weightRules: draft.weightRules.map(narrow),
  }
  if (groups.length > 0) return next
  return (['price', 'stock', 'weight'] as const).reduce((d, kind) => (d[VARY_KEYS[kind]] ? setVary(d, kind, false) : d), next)
}

export function addOption(draft: Draft, group: number, name = ''): Draft {
  return {
    ...draft,
    groups: draft.groups.map((g, i) => (i !== group ? g : { ...g, options: [...g.options, { ref: Math.max(0, ...g.options.map((o) => o.ref)) + 1, name }] })),
  }
}

/** Removes an option and the rules that named it; a kind left without rules gets a blank catch-all. */
export function removeOption(draft: Draft, group: number, ref: number): Draft {
  const groups = draft.groups.map((g, i) => (i !== group ? g : { ...g, options: g.options.filter((o) => o.ref !== ref) }))
  const keep = <T extends { opts: Opts }>(rules: T[], blank: (opts: Opts) => T) => {
    const left = rules.filter((rule) => rule.opts[group] !== ref)
    return left.length ? left : [blank(groups.map(() => null))]
  }
  return {
    ...draft, groups,
    priceRules: keep(draft.priceRules, (opts) => blankPrice(opts)), resellerRules: draft.resellerRules.filter((rule) => rule.opts[group] !== ref), stockRules: keep(draft.stockRules, blankStock), weightRules: keep(draft.weightRules, blankWeight),
  }
}

/**
 * Turns variation of one kind on or off. Off keeps one catch-all rule: the first rule (for prices, the first of each
 * wholesale tier), with every condition set to Apa Saja. A stock rule keeps its id, so its history continues.
 */
export function setVary(draft: Draft, kind: RuleKind, on: boolean): Draft {
  const key = ({ price: 'varyPrice', stock: 'varyStock', weight: 'varyWeight' } as const)[kind]
  if (on) return { ...draft, [key]: true }
  const opts = anyOpts(draft)
  if (kind === 'price') {
    const tiers = new Map<number, DraftPrice>()
    for (const rule of draft.priceRules) if (!tiers.has(rule.minQty ?? 1)) tiers.set(rule.minQty ?? 1, { ...rule, opts })
    const rules = [...tiers.values()].sort((a, b) => (a.minQty ?? 1) - (b.minQty ?? 1))
    return { ...draft, varyPrice: false, priceRules: rules.length ? rules : [blankPrice(opts)], resellerRules: draft.resellerRules.map((rule) => ({ ...rule, opts })) }
  }
  if (kind === 'stock') return { ...draft, varyStock: false, stockRules: [draft.stockRules[0] ? { ...draft.stockRules[0], opts } : blankStock(opts)] }
  return { ...draft, varyWeight: false, weightRules: [draft.weightRules[0] ? { ...draft.weightRules[0], opts } : blankWeight(opts)] }
}

/** Grosir off drops the tiers above quantity 1. */
export function setWholesale(draft: Draft, on: boolean): Draft {
  if (on) return { ...draft, wholesale: true }
  const rules = draft.priceRules.filter((rule) => (rule.minQty ?? 1) === 1)
  return { ...draft, wholesale: false, priceRules: rules.length ? rules : [blankPrice(anyOpts(draft))], resellerRules: draft.resellerRules.filter((rule) => (rule.minQty ?? 1) === 1) }
}

/** The rules as they would resolve now: a price or weight still blank counts as no rule; blank stock as 0. */
export function previewRules(draft: Draft): ProductRules {
  return {
    groups: draft.groups,
    trackStock: draft.trackStock,
    priceRules: draft.priceRules.flatMap((r): PriceRule[] => (r.price === null ? [] : [{ opts: r.opts, minQty: r.minQty ?? 1, price: r.price, compareAt: r.compareAt, cost: r.cost }])),
    stockRules: draft.stockRules.map((r): StockRule => ({ opts: r.opts, sku: r.sku, stock: r.stock ?? 0 })),
    weightRules: draft.weightRules.flatMap((r): WeightRule[] => (r.grams === null ? [] : [{ opts: r.opts, grams: r.grams }])),
  }
}
