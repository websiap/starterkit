import { describe, expect, it, beforeEach } from 'vitest'
import type { Bundle } from './bundle'
import { bundleTotal, parseBundle, spreadPrice } from './bundle'
import type { PricedCart } from './cart-pricing'
import type { Product } from './contract'
import type { OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/bundles'
const addProduct = async (name: string, price: number) => (await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin,
  body: productInput(10, { name, priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: null }] }) })).json<Product>())
const bundleBody = (groups: { name: string; optional: string; products: string[] }[], priceType = 'cut', priceValue = 10_000) =>
  ({ name: 'Paket Hemat', slug: '', description: 'Isi sesuai pilihan.', image: null, visibility: 'public', groups, priceType, priceValue })
const cart = async (lines: unknown[]) => (await call('/api/shopkit/cart', { method: 'POST', body: { lines } })).json<PricedCart>()

describe('bundle', () => {
  it('prices: total, flat, cut and percent, spread over the picks in whole rupiah', () => {
    expect(bundleTotal('total', 0, 90_000)).toBe(90_000)
    expect(bundleTotal('flat', 75_000, 90_000)).toBe(75_000)
    expect(bundleTotal('cut', 100_000, 90_000)).toBe(0)
    expect(bundleTotal('percent', 10, 90_000)).toBe(81_000)
    expect(spreadPrice([50_000, 40_000], 80_001)).toEqual([44_445, 35_556])
    expect(spreadPrice([0, 0], 1_000)).toEqual([1_000, 0])
    expect(parseBundle(bundleBody([{ name: 'Bonus', optional: 'checked', products: ['P-aaaaa'] }]))).toEqual({ errors: { groups: 'Minimal satu grup harus wajib.' } })
    expect(parseBundle(bundleBody([{ name: 'Kaos', optional: 'no', products: ['P-aaaaa'] }], 'percent', 100))).toEqual({ errors: { priceValue: 'Potongan 1–99%.' } })
  })

  it('staff build a bundle; the cart checks its picks and the order keeps the bundle', async () => {
    const { courier } = await readyStore(admin, 10)
    const kaos = await addProduct('Kaos Hitam', 50_000)
    const kemeja = await addProduct('Kemeja', 70_000)
    const topi = await addProduct('Topi', 40_000)
    const made = await call(API, { method: 'POST', cookie: admin, body: bundleBody([
      { name: 'Atasan', optional: 'no', products: [kaos.code, kemeja.code] },
      { name: 'Aksesoris', optional: 'unchecked', products: [topi.code] },
    ]) })
    expect(made.status).toBe(201)
    const bundle = await made.json<Bundle>()
    expect(bundle).toMatchObject({ code: expect.stringMatching(/^B-/), slug: 'paket-hemat', groups: [{ name: 'Atasan', products: [{ code: kaos.code, name: 'Kaos Hitam' }, { code: kemeja.code, name: 'Kemeja' }] }, { optional: 'unchecked' }] })
    expect((await call(API, { cookie: admin })).status).toBe(200)

    // Kaos + topi: 90.000 minus 10.000, spread 50:40.
    const ref = (group: number) => ({ code: bundle.code, key: 'abc123', group })
    const priced = await cart([{ code: kaos.code, combo: [], qty: 2, bundle: ref(0) }, { code: topi.code, combo: [], qty: 2, bundle: ref(1) }])
    expect(priced.lines.map((l) => [l.price, l.compareAt, l.bundle?.name])).toEqual([[44_445, 50_000, 'Paket Hemat'], [35_555, 40_000, 'Paket Hemat']])
    expect(priced.subtotal).toBe(160_000)
    // A pick outside its group, or a missing required group, sells at normal prices.
    const wrong = await cart([{ code: topi.code, combo: [], qty: 1, bundle: ref(0) }])
    expect(wrong.lines[0]).toMatchObject({ price: 40_000, bundle: null, problem: 'qty' })
    // Quantities of one bundle are kept equal.
    const uneven = await cart([{ code: kemeja.code, combo: [], qty: 3, bundle: ref(0) }, { code: topi.code, combo: [], qty: 1, bundle: ref(1) }])
    expect(uneven.lines.map((l) => l.qty)).toEqual([1, 1])
    expect(uneven.lines.map((l) => l.problem)).toEqual(['qty', null])
    // A pick with a minimum purchase raises the whole bundle to it, at the price and weight of that quantity.
    const lusin = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(10, { name: 'Kaos Kaki', minQty: 2, wholesale: true,
      priceRules: [{ opts: [], minQty: 1, price: 20_000, compareAt: null, cost: null }, { opts: [], minQty: 3, price: 15_000, compareAt: null, cost: null }] }) })).json<Product>()
    const pair = await (await call(API, { method: 'POST', cookie: admin, body: { ...bundleBody([{ name: 'Kaos', optional: 'no', products: [kaos.code] }, { name: 'Kaos kaki', optional: 'no', products: [lusin.code] }], 'total', 0), name: 'Paket Kaki' } })).json<Bundle>()
    const pairLines = (a: number, b: number) => [{ code: kaos.code, combo: [], qty: a, bundle: { code: pair.code, key: 'pair01', group: 0 } }, { code: lusin.code, combo: [], qty: b, bundle: { code: pair.code, key: 'pair01', group: 1 } }]
    expect(await cart(pairLines(1, 1))).toMatchObject({ subtotal: 140_000, grams: 2_000, lines: [{ qty: 2 }, { qty: 2 }] })
    expect(await cart(pairLines(2, 5))).toMatchObject({ subtotal: 140_000, grams: 2_000, lines: [{ qty: 2 }, { qty: 2, price: 20_000 }] })
    expect(await cart(pairLines(20, 20))).toMatchObject({ ready: true, lines: [{ qty: 10 }, { qty: 10, price: 15_000 }] })

    const placed = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.80', body: {
      ...BUYER, lines: [{ code: kemeja.code, combo: [], qty: 1, bundle: ref(0) }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 } })
    expect(placed.status).toBe(201)
    const { number } = await placed.json<OrderCreated>()
    const order = await (await call(`/api/admin/shopkit/orders/${number}`, { cookie: admin })).json<{ items: { name: string; price: number; bundle: string | null }[] }>()
    expect(order.items).toEqual([expect.objectContaining({ name: 'Kemeja', price: 60_000, bundle: 'Paket Hemat' })])

    // Stock came off the pick.
    expect((await (await call(`/api/admin/shopkit/products/${kemeja.code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock).toBe(9)

    // The storefront page; a hidden bundle is gone, and its lines sell at normal prices.
    expect((await call('/paket/paket-hemat')).status).toBe(200)
    await call(`${API}/${bundle.code}`, { method: 'PUT', cookie: admin, body: { ...bundleBody([{ name: 'Atasan', optional: 'no', products: [kaos.code] }]), visibility: 'hidden' } })
    expect((await call('/paket/paket-hemat')).status).toBe(404)
    expect((await cart([{ code: kaos.code, combo: [], qty: 1, bundle: ref(0) }])).lines[0]).toMatchObject({ price: 50_000, message: 'Paket ini tidak lagi dijual: harga normal.' })
    expect((await call(`${API}/${bundle.code}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${bundle.code}`, { cookie: admin })).status).toBe(404)
  })
})
