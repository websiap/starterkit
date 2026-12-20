import { describe, expect, it } from 'vitest'
import { addGroup, addOption, emptyDraft, previewRules, removeGroup, removeOption, setVary, setWholesale, type Draft } from './product-form'

function kaos(): Draft {
  let draft = emptyDraft()
  draft = addGroup(draft, 'Ukuran', ['M', 'L'])
  draft = addGroup(draft, 'Warna', ['Hitam'])
  draft = setVary(draft, 'price', true)
  draft = setVary(draft, 'stock', true)
  return {
    ...draft,
    priceRules: [{ opts: [2, null], minQty: 1, price: 90_000, compareAt: null, cost: null }, { opts: [null, null], minQty: 1, price: 85_000, compareAt: null, cost: null }],
    stockRules: [{ id: 7, opts: [1, 1], sku: 'M', stock: 3 }, { opts: [2, null], sku: 'L', stock: 2 }],
  }
}

describe('product form state', () => {
  it('starts with one catch-all rule of each kind', () => {
    const draft = emptyDraft()
    expect([draft.priceRules, draft.stockRules, draft.weightRules].map((rules) => rules.map((rule) => rule.opts))).toEqual([[[]], [[]], [[]]])
  })

  it('widens every rule when a group is added and narrows it when one is removed', () => {
    const draft = kaos()
    expect(draft.groups.map((g) => g.options.map((o) => [o.ref, o.name]))).toEqual([[[1, 'M'], [2, 'L']], [[1, 'Hitam']]])
    expect(draft.weightRules[0]!.opts).toEqual([null, null])
    const without = removeGroup(draft, 0)
    expect(without.groups.map((g) => g.name)).toEqual(['Warna'])
    expect(without.priceRules.map((r) => r.opts)).toEqual([[null], [null]])
    expect(without.stockRules.map((r) => r.opts)).toEqual([[1], [null]])
    expect([without.varyPrice, without.varyStock, without.varyWeight]).toEqual([true, true, false])
    const none = removeGroup(without, 0)
    expect(none.groups).toEqual([])
    expect([none.varyPrice, none.varyStock, none.varyWeight]).toEqual([false, false, false])
    expect(none.priceRules.map((r) => r.opts)).toEqual([[]])
    expect(none.stockRules).toEqual([{ id: 7, opts: [], sku: 'M', stock: 3 }])
  })

  it('gives a new option the next ref and drops the rules of a removed one', () => {
    const draft = addOption(kaos(), 0, 'XL')
    expect(draft.groups[0]!.options.at(-1)).toEqual({ ref: 3, name: 'XL' })
    const removed = removeOption(draft, 0, 2)
    expect(removed.priceRules.map((r) => r.price)).toEqual([85_000])
    expect(removed.stockRules.map((r) => r.sku)).toEqual(['M'])
    // No rule left: a blank catch-all takes its place.
    expect(removeOption(removeOption(draft, 0, 2), 0, 1).stockRules).toEqual([{ opts: [null, null], sku: '', stock: 0 }])
  })

  it('collapses rules to one catch-all when a kind stops varying, keeping wholesale tiers and stock identity', () => {
    const draft = setWholesale(kaos(), true)
    draft.priceRules.push({ opts: [null, null], minQty: 10, price: 80_000, compareAt: null, cost: null })
    const flat = setVary(draft, 'price', false)
    expect(flat.priceRules.map((r) => [r.opts, r.minQty, r.price])).toEqual([[[null, null], 1, 90_000], [[null, null], 10, 80_000]])
    expect(setWholesale(flat, false).priceRules.map((r) => r.minQty)).toEqual([1])
    expect(setVary(kaos(), 'stock', false).stockRules).toEqual([{ id: 7, opts: [null, null], sku: 'M', stock: 3 }])
  })

  it('previews blank values as missing rules', () => {
    const draft = emptyDraft()
    expect(previewRules(draft)).toMatchObject({ priceRules: [], stockRules: [{ stock: 0 }], weightRules: [] })
  })
})
