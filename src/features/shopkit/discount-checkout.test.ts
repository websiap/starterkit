import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Product } from './contract'
import type { DiscountInput, StoredDiscount } from './discount-form'
import type { AdminOrder, CheckoutPreview, OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/discounts'
const input = (patch: Partial<DiscountInput> = {}): DiscountInput => ({
  name: 'Buka Toko', type: 'percent', value: 10, maxAmount: null, freeProduct: null, minTotal: null, minQty: null, payment: null,
  customerIds: [], groupIds: [], productIds: [], catalogIds: [], categoryIds: [], startsAt: null, endsAt: null,
  code: 'buka10', maxUses: null, maxPerCustomer: null, stackable: true, active: true, tags: [], notes: '', ...patch,
})
const create = async (patch: Partial<DiscountInput> = {}) => {
  const response = await call(API, { method: 'POST', cookie: admin, body: input(patch) })
  if (response.status !== 201) throw new Error(`discount ${response.status}: ${await response.text()}`)
  return response.json<StoredDiscount>()
}

type Store = Awaited<ReturnType<typeof readyStore>>
const preview = async (store: Store, qty: number, coupon = '', extra: Record<string, unknown> = {}) =>
  (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines: [{ code: store.product.code, combo: [], qty }], district: BUYER.district, shipping: `courier:${store.courier.id}`, payment: 'transfer', coupon, ...extra } })).json<CheckoutPreview>()
const checkout = (store: Store, qty: number, coupon: string, expectedTotal: number, ip = '203.0.113.50') => call('/api/shopkit/checkout', { method: 'POST', ip, body: {
  ...BUYER, lines: [{ code: store.product.code, combo: [], qty }], shipping: `courier:${store.courier.id}`, payment: 'transfer', coupon, expectedTotal,
} })
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()

describe('discounts admin', () => {
  it('adds, lists, edits, and deletes; coupon codes are unique and uppercase', async () => {
    const saved = await create()
    expect(saved).toMatchObject({ code: 'BUKA10', publicId: expect.stringMatching(/^I-[A-Za-z0-9]{5}$/), name: 'Buka Toko', uses: 0 })
    expect((await call(API, { method: 'POST', cookie: admin, body: input({ name: 'Lain' }) })).status).toBe(422)
    expect((await call(API, { method: 'POST', cookie: admin, body: input({ code: '', name: '' }) })).status).toBe(422)
    expect((await call(API, { method: 'POST', cookie: admin, body: input({ code: '', type: 'free_product', freeProduct: null }) })).status).toBe(422)
    const list = await (await call(`${API}?q=buka`, { cookie: admin })).json<ListPage<StoredDiscount>>()
    expect(list.items.map((d) => d.publicId)).toEqual([saved.publicId])
    expect((await call(`${API}/${saved.publicId}`, { method: 'PUT', cookie: admin, body: input({ value: 15 }) })).status).toBe(200)
    expect(await (await call(`${API}/${saved.publicId}`, { cookie: admin })).json()).toMatchObject({ value: 15 })
    expect((await call(`${API}/${saved.publicId}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${saved.publicId}`, { cookie: admin })).status).toBe(404)
  })
})

describe('discounts at checkout', () => {
  it('the preview shows the coupon, matching coupons, and automatic discounts; the order charges them', async () => {
    const store = await readyStore(admin, 20)
    await create()
    await create({ name: 'Gratis Ongkir', code: '', type: 'free_shipping', value: 0, minTotal: 100_000 })

    const plain = await preview(store, 1)
    expect(plain.discounts).toMatchObject({ products: 0, shipping: 0, applied: [] })
    expect(plain.coupons).toEqual([{ code: 'BUKA10', name: 'Buka Toko', type: 'percent' }])
    expect((await preview(store, 1, 'nope')).discounts.coupon).toEqual({ code: 'NOPE', error: 'Kode kupon tidak ditemukan.' })

    const both = await preview(store, 2, 'buka10')
    expect(both.discounts).toMatchObject({ products: 10_000, shipping: 10_000, applied: [{ name: 'Gratis Ongkir' }, { name: 'Buka Toko' }] })

    expect((await checkout(store, 2, 'buka10', 110_000)).status).toBe(409) // the buyer saw a different total
    const response = await checkout(store, 2, 'buka10', 90_000)
    expect(response.status).toBe(201)
    const order = await detail(await response.json<OrderCreated>())
    expect(order).toMatchObject({ subtotal: 100_000, discount: 20_000, total: 90_000 + order.uniqueCode })
    expect(order.discounts).toEqual([
      { name: 'Gratis Ongkir', code: '', amount: 10_000, shipping: true },
      { name: 'Buka Toko', code: 'BUKA10', amount: 10_000, shipping: false },
    ])
    expect((await checkout(store, 1, 'SALAH', 50_000 + 10_000, '203.0.113.51')).status).toBe(422)
  })

  it('enforces Penggunaan Maksimal; a cancelled order gives its use back', async () => {
    const store = await readyStore(admin, 20)
    const coupon = await create({ maxUses: 1 })
    const first = await (await checkout(store, 1, 'BUKA10', 55_000)).json<OrderCreated>()
    expect((await (await call(`${API}/${coupon.publicId}`, { cookie: admin })).json<StoredDiscount>()).uses).toBe(1)
    const again = await checkout(store, 1, 'BUKA10', 55_000, '203.0.113.60')
    expect(again.status).toBe(422)
    expect(await again.json()).toMatchObject({ errors: { coupon: 'Kuota kupon ini sudah habis.' } })
    await call(`/api/shopkit/invoice/${first.number}/cancel`, { method: 'POST', body: { secret: first.secret } })
    expect((await checkout(store, 1, 'BUKA10', 55_000, '203.0.113.61')).status).toBe(201)
  })

  it('Dapat produk gratis adds the product at Rp0 and takes its stock', async () => {
    const store = await readyStore(admin, 20)
    const gift = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(3, { name: 'Stiker' }) })).json<Product>()
    await create({ name: 'Bonus Stiker', code: '', type: 'free_product', value: 0, freeProduct: { code: gift.code, combo: [], qty: 2 } })
    expect((await preview(store, 1)).discounts.free).toEqual([{ code: gift.code, combo: [], qty: 2 }])
    const order = await detail(await (await checkout(store, 1, '', 60_000)).json<OrderCreated>())
    expect(order.items).toMatchObject([{ name: 'Kaos', price: 50_000, qty: 1 }, { name: 'Stiker', price: 0, qty: 2 }])
    expect(order.subtotal).toBe(50_000)
    const stock = await (await call(`/api/admin/shopkit/products/${gift.code}`, { cookie: admin })).json<Product>()
    expect(stock.stockRules[0]!.stock).toBe(1)
  })
})
