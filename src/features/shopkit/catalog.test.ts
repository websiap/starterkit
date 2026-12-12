import { describe, expect, it } from 'vitest'
import { catalogMatches, parseCatalog, type CatalogProduct } from './catalog'

const kaos: CatalogProduct = { name: 'Kaos Polos Katun', price: 85_000, tags: ['kaos', 'katun'], categoryId: 1 }
const topi: CatalogProduct = { name: 'Topi Rajut', price: 40_000, tags: ['aksesoris'], categoryId: null }

describe('catalog conditions', () => {
  it('matches name and tags with Berdu’s text operators, ignoring case', () => {
    const one = (field: 'name' | 'tags', op: string, value: string) => [kaos, topi].filter((p) => catalogMatches(p, 'all', [{ field, op, value } as never])).map((p) => p.name)
    expect(one('name', 'starts', 'kaos')).toEqual(['Kaos Polos Katun'])
    expect(one('name', 'ends', 'RAJUT')).toEqual(['Topi Rajut'])
    expect(one('name', 'contains', 'o')).toEqual(['Kaos Polos Katun', 'Topi Rajut'])
    expect(one('name', 'not_contains', 'katun')).toEqual(['Topi Rajut'])
    expect(one('tags', 'contains', 'sesor')).toEqual(['Topi Rajut'])
    expect(one('tags', 'starts', 'kat')).toEqual(['Kaos Polos Katun'])
    expect(one('tags', 'not_contains', 'kaos')).toEqual(['Topi Rajut'])
  })

  it('compares the lowest price and the category', () => {
    expect(catalogMatches(kaos, 'all', [{ field: 'price', op: 'gte', value: 85_000 }])).toBe(true)
    expect(catalogMatches(kaos, 'all', [{ field: 'price', op: 'lte', value: 84_999 }])).toBe(false)
    expect(catalogMatches(topi, 'all', [{ field: 'price', op: 'eq', value: 40_000 }])).toBe(true)
    expect(catalogMatches({ ...topi, price: null }, 'all', [{ field: 'price', op: 'gte', value: 0 }])).toBe(false)
    expect(catalogMatches(kaos, 'all', [{ field: 'category', op: 'is', value: 1 }])).toBe(true)
    expect(catalogMatches(topi, 'all', [{ field: 'category', op: 'is_not', value: 1 }])).toBe(true)
  })

  it('needs every condition, or any one of them', () => {
    const conditions = [{ field: 'name', op: 'contains', value: 'kaos' }, { field: 'price', op: 'lte', value: 50_000 }] as const
    expect([kaos, topi].filter((p) => catalogMatches(p, 'all', [...conditions]))).toEqual([])
    expect([kaos, topi].filter((p) => catalogMatches(p, 'any', [...conditions]))).toEqual([kaos, topi])
    expect(catalogMatches(kaos, 'all', [])).toBe(false)
  })

  it('parses a catalog form', () => {
    expect(parseCatalog({ name: ' Promo ', kind: 'auto', match: 'any', conditions: [{ field: 'price', op: 'lte', value: 50_000 }], productIds: [] }))
      .toEqual({ value: { name: 'Promo', slug: '', kind: 'auto', match: 'any', conditions: [{ field: 'price', op: 'lte', value: 50_000 }], productIds: [] } })
    expect(parseCatalog({ name: 'X', kind: 'manual', match: 'all', conditions: [], productIds: [3, 3, 1] })).toMatchObject({ value: { productIds: [3, 1] } })
    expect(parseCatalog({ name: '', kind: 'auto', match: 'all', conditions: [{ field: 'name', op: 'gte', value: 'a' }], productIds: [] }))
      .toEqual({ errors: { name: expect.any(String), conditions: 'Kondisi ke-1 tidak valid.' } })
    expect(parseCatalog({ name: 'X', kind: 'auto', match: 'all', conditions: [], productIds: [] })).toEqual({ errors: { conditions: 'Tambahkan paling tidak satu kondisi.' } })
  })
})
