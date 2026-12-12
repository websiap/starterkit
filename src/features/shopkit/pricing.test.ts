import { describe, expect, it } from 'vitest'
import { combinations, matches, priceFor, ruleLabel, stockRuleFor, summarize, weightFor, type Group, type PriceRule } from './pricing'

// Ukuran (M=1, L=2) × Warna (Hitam=1, Putih=2), as in SPEC acceptance 1.
const groups: Group[] = [
  { name: 'Ukuran', options: [{ ref: 1, name: 'M' }, { ref: 2, name: 'L' }] },
  { name: 'Warna', options: [{ ref: 1, name: 'Hitam' }, { ref: 2, name: 'Putih' }] },
]
const price = (opts: (number | null)[], value: number, extra: Partial<PriceRule> = {}): PriceRule => ({ opts, minQty: 1, price: value, compareAt: null, cost: null, ...extra })
const priceRules = [price([2, null], 90_000, { compareAt: 110_000, cost: 55_000 }), price([null, null], 85_000, { compareAt: 100_000, cost: 50_000 })]

describe('rules', () => {
  it('matches "Apa Saja" (null) with any option', () => {
    expect(matches([null, null], [1, 2])).toBe(true)
    expect(matches([2, null], [2, 1])).toBe(true)
    expect(matches([2, null], [1, 1])).toBe(false)
    expect(matches([], [])).toBe(true)
  })

  it('lists every combination in group and option order', () => {
    expect(combinations(groups)).toEqual([[1, 1], [1, 2], [2, 1], [2, 2]])
    expect(combinations([])).toEqual([[]])
    expect(combinations([{ name: 'Ukuran', options: [] }])).toEqual([])
  })

  it('uses the first matching rule from the top', () => {
    expect(priceFor(priceRules, [2, 1])?.price).toBe(90_000)
    expect(priceFor(priceRules, [1, 2])?.price).toBe(85_000)
    // Reversed, the catch-all wins for everything.
    expect(priceFor([...priceRules].reverse(), [2, 1])?.price).toBe(85_000)
    expect(priceFor([price([2, null], 90_000)], [1, 1])).toBeNull()
  })

  it('takes the highest wholesale tier the quantity reaches, per combination', () => {
    const rules = [price([null], 10_000), price([null], 9_000, { minQty: 10 }), price([null], 8_000, { minQty: 50 })]
    expect([1, 9, 10, 49, 50, 500].map((qty) => priceFor(rules, [1], qty)?.price)).toEqual([10_000, 10_000, 9_000, 9_000, 8_000, 8_000])
  })

  it('finds the stock rule (a shared pool when it uses Apa Saja) and the weight', () => {
    const stock = [{ opts: [2, 2], sku: 'L-PTH', stock: 3 }, { opts: [null, null], sku: 'KAOS', stock: 10 }]
    expect(stockRuleFor(stock, [2, 2])).toBe(0)
    expect(stockRuleFor(stock, [1, 1])).toBe(1)
    expect(stockRuleFor(stock, [2, 1])).toBe(1)
    expect(weightFor([{ opts: [2, null], grams: 250 }, { opts: [null, null], grams: 200 }], [2, 1])).toBe(250)
    expect(weightFor([], [1, 1])).toBeNull()
  })

  it('labels a rule with option names and * for Apa Saja', () => {
    expect(ruleLabel(groups, [2, null])).toBe('L / *')
    expect(ruleLabel(groups, [null, null])).toBe('* / *')
    expect(ruleLabel([], [])).toBe('*')
  })
})

describe('summary of a product', () => {
  it('shows each combination, the price range, and what no rule covers', () => {
    const summary = summarize({
      groups,
      priceRules,
      stockRules: [{ opts: [null, null], sku: 'KAOS-001', stock: 10 }],
      weightRules: [{ opts: [2, null], grams: 250 }],
      trackStock: true,
    })
    expect(summary.combos.map((c) => [c.label, c.price, c.compareAt, c.stock, c.sku, c.grams])).toEqual([
      ['M, Hitam', 85_000, 100_000, 10, 'KAOS-001', null],
      ['M, Putih', 85_000, 100_000, 10, 'KAOS-001', null],
      ['L, Hitam', 90_000, 110_000, 10, 'KAOS-001', 250],
      ['L, Putih', 90_000, 110_000, 10, 'KAOS-001', 250],
    ])
    expect(summary.priceRange).toEqual([85_000, 90_000])
    expect(summary.uncovered).toEqual({ price: 0, stock: 0, weight: 2 })
  })

  it('treats a product without variations as one combination, and ignores stock when not tracked', () => {
    const summary = summarize({ groups: [], priceRules: [price([], 50_000)], stockRules: [], weightRules: [{ opts: [], grams: 100 }], trackStock: false })
    expect(summary.combos).toEqual([{ combo: [], label: '', price: 50_000, compareAt: null, cost: null, stockRule: null, stock: null, sku: '', grams: 100 }])
    expect(summary.priceRange).toEqual([50_000, 50_000])
    expect(summary.uncovered).toEqual({ price: 0, stock: 0, weight: 0 })
  })

  it('has no price range when no combination has a price', () => {
    const summary = summarize({ groups, priceRules: [], stockRules: [], weightRules: [], trackStock: true })
    expect(summary.priceRange).toBeNull()
    expect(summary.uncovered).toEqual({ price: 4, stock: 4, weight: 4 })
  })
})
