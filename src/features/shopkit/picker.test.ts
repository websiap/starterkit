import { describe, expect, it } from 'vitest'
import { optionAvailable, selection, type Buyable } from './picker'

// Kaos: Ukuran (S=1, M=2, L=3) × Warna (Hitam=4, Putih=5). L costs more; M/Putih is sold out; wholesale from 12.
const kaos: Buyable = {
  groups: [{ name: 'Ukuran', options: [{ ref: 1, name: 'S' }, { ref: 2, name: 'M' }, { ref: 3, name: 'L' }] }, { name: 'Warna', options: [{ ref: 4, name: 'Hitam' }, { ref: 5, name: 'Putih' }] }],
  resellerRules: [],
  priceRules: [
    { opts: [3, null], minQty: 1, price: 90_000, compareAt: 120_000 },
    { opts: [null, null], minQty: 1, price: 85_000, compareAt: null },
    { opts: [null, null], minQty: 12, price: 75_000, compareAt: null },
  ],
  stock: [{ opts: [2, 5], stock: 0 }, { opts: [null, null], stock: 7 }],
  trackStock: true,
  allowBackorder: false,
}

describe('variation picker', () => {
  it('shows the range until every group is chosen, then the combination’s price and stock', () => {
    expect(selection(kaos, [null, null], 1)).toMatchObject({ combo: null, min: 85_000, max: 90_000 })
    expect(selection(kaos, [3, null], 1)).toMatchObject({ combo: null, min: 90_000, max: 90_000 })
    expect(selection(kaos, [3, 4], 1)).toEqual({ combo: [3, 4], min: 90_000, max: 90_000, price: 90_000, compareAt: 120_000, stock: 7, buyable: true })
    expect(selection(kaos, [1, 4], 12)).toMatchObject({ price: 75_000, compareAt: null })
    expect(selection(kaos, [2, 5], 1)).toMatchObject({ stock: 0, buyable: false })
  })

  it('disables an option that no available combination with the other choices has', () => {
    expect(optionAvailable(kaos, [null, null], 1, 5)).toBe(true)
    expect(optionAvailable(kaos, [2, null], 1, 5)).toBe(false)
    expect(optionAvailable(kaos, [2, null], 1, 4)).toBe(true)
    // Choosing Putih first disables M, whatever was picked in that group.
    expect(optionAvailable(kaos, [2, 5], 0, 2)).toBe(false)
    expect(optionAvailable(kaos, [2, 5], 0, 1)).toBe(true)
  })

  it('sells anything when stock is not tracked or backorders are allowed, and handles products without variations', () => {
    expect(optionAvailable({ ...kaos, allowBackorder: true }, [2, null], 1, 5)).toBe(true)
    expect(selection({ ...kaos, trackStock: false }, [2, 5], 1)).toMatchObject({ stock: null, buyable: true })
    const plain: Buyable = { groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price: 10_000, compareAt: null }], stock: [{ opts: [], stock: 0 }], trackStock: true, allowBackorder: false }
    expect(selection(plain, [], 1)).toMatchObject({ combo: [], price: 10_000, stock: 0, buyable: false })
  })
})
