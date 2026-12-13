import { beforeEach, describe, expect, it } from 'vitest'
import type { PricedCart } from './cart-pricing'
import type { Product, ProductInput } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

function product(name: string, price: number, extra: Partial<ProductInput> = {}): ProductInput {
  return {
    name, description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: false, allowBackorder: false,
    length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
    seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: null }], stockRules: [], weightRules: [{ opts: [], grams: 100 }], ...extra,
  }
}
const create = async (input: ProductInput) => {
  const response = await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: input })
  expect(response.status).toBe(201)
  return response.json<Product>()
}
const price = async (lines: unknown) => {
  const response = await call('/api/shopkit/cart', { method: 'POST', body: { lines } })
  expect(response.status).toBe(200)
  return response.json<PricedCart>()
}

// Kaos: Ukuran M (1) / L (2); L costs more and weighs more; M and L share one stock of 5; wholesale from 6.
const kaos = (extra: Partial<ProductInput> = {}) => product('Kaos', 85_000, {
  varyPrice: true, varyWeight: true, wholesale: true, trackStock: true, groups: [{ name: 'Ukuran', options: [{ ref: 1, name: 'M' }, { ref: 2, name: 'L' }] }],
  priceRules: [{ opts: [2], minQty: 1, price: 90_000, compareAt: 120_000, cost: 41_111 }, { opts: [null], minQty: 1, price: 85_000, compareAt: null, cost: 41_111 }, { opts: [null], minQty: 4, price: 80_000, compareAt: null, cost: 41_111 }],
  stockRules: [{ opts: [null], sku: 'KAOS', stock: 5 }], weightRules: [{ opts: [2], grams: 250 }, { opts: [null], grams: 200 }], length: 30, width: 20, height: 2, ...extra,
})

describe('cart pricing', () => {
  it('prices each line from the rules, with wholesale tiers and weights, and totals what can be bought', async () => {
    const shirt = await create(kaos())
    const cap = await create(product('Topi', 40_000))
    const cart = await price([{ code: shirt.code, combo: [2], qty: 1 }, { code: shirt.code, combo: [1], qty: 4 }, { code: cap.code, combo: [], qty: 2 }])
    expect(cart.lines.map((l) => [l.name, l.variant, l.qty, l.price, l.compareAt, l.subtotal, l.grams, l.problem])).toEqual([
      ['Kaos', 'L', 1, 90_000, 120_000, 90_000, 250, null],
      ['Kaos', 'M', 4, 80_000, null, 320_000, 800, null],
      ['Topi', '', 2, 40_000, null, 80_000, 200, null],
    ])
    expect(cart).toMatchObject({ subtotal: 490_000, grams: 1250, count: 7, ready: true })
    expect(JSON.stringify(cart)).not.toMatch(/41111|KAOS|cost/)
  })

  it('caps quantities at the stock left (shared by combinations), the minimum, and the maximum', async () => {
    const shirt = await create(kaos({ maxQty: 3 }))
    const cart = await price([{ code: shirt.code, combo: [1], qty: 3 }, { code: shirt.code, combo: [2], qty: 3 }])
    expect(cart.lines.map((l) => [l.qty, l.problem, l.message])).toEqual([
      [3, null, null],
      [2, 'qty', 'Jumlah disesuaikan, stok tersisa 2.'],
    ])
    expect(cart.ready).toBe(true)
    const capped = await price([{ code: shirt.code, combo: [1], qty: 9 }])
    expect(capped.lines[0]).toMatchObject({ qty: 3, problem: 'qty', message: 'Maksimal pembelian 3.' })
    const minimum = await create(product('Stiker', 2_000, { minQty: 10 }))
    expect((await price([{ code: minimum.code, combo: [], qty: 1 }])).lines[0]).toMatchObject({ qty: 10, problem: 'qty', message: 'Minimal pembelian 10.' })
  })

  it('flags lines that cannot be bought, leaves them out of the total, and blocks checkout', async () => {
    const shirt = await create(kaos({ varyStock: true, stockRules: [{ opts: [2], sku: 'L', stock: 0 }, { opts: [null], sku: 'M', stock: 5 }] }))
    const hidden = await create(product('Rahasia', 1_000, { visibility: 'hidden' }))
    const cap = await create(product('Topi', 40_000))
    const cart = await price([
      { code: shirt.code, combo: [2], qty: 1 }, { code: shirt.code, combo: [9], qty: 1 }, { code: hidden.code, combo: [], qty: 1 },
      { code: 'P-tidakada', combo: [], qty: 1 }, { code: cap.code, combo: [], qty: 1 },
    ])
    expect(cart.lines.map((l) => [l.problem, l.message])).toEqual([
      ['sold_out', 'Stok habis.'],
      ['gone', 'Variasi ini tidak lagi tersedia.'],
      ['gone', 'Produk ini tidak lagi dijual.'],
      ['gone', 'Produk ini tidak lagi dijual.'],
      [null, null],
    ])
    expect(cart).toMatchObject({ subtotal: 40_000, count: 1, ready: false })
    expect(await price([])).toMatchObject({ lines: [], subtotal: 0, ready: false })
  })

  it('refuses a malformed cart', async () => {
    for (const body of [{}, { lines: 'x' }, { lines: [{ code: 1, combo: [], qty: 1 }] }, { lines: [{ code: 'P-a', combo: [], qty: 0 }] }, { lines: Array.from({ length: 101 }, () => ({ code: 'P-a', combo: [], qty: 1 })) }]) {
      expect((await call('/api/shopkit/cart', { method: 'POST', body })).status).toBe(400)
    }
  })
})
