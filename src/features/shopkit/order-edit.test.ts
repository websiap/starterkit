import { beforeEach, describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated, OrderEdit } from './order'
import { productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const edit = (o: OrderCreated, body: unknown) => call(`/api/admin/shopkit/orders/${o.number}`, { method: 'PUT', cookie: admin, body })

/** The edit form as the detail shows it now. */
function formOf(order: AdminOrder): OrderEdit {
  return {
    items: order.items.map((i) => ({ position: i.position, qty: i.qty, price: i.price })),
    name: order.buyer.name, phone: order.buyer.phone, email: order.buyer.email,
    pickup: order.shipping.pickup, district: order.address?.district ?? '', address: order.address?.line ?? '', postalCode: order.address?.postalCode ?? '',
    shippingName: order.shipping.name, shippingCost: order.shipping.cost, shippingEstimate: order.shipping.estimate, dropshipper: order.dropshipper,
  }
}

describe('Edit Order (staff)', () => {
  it('changes quantities and prices, adds a product, and moves the stock with it', async () => {
    const store = await readyStore(admin, 10)
    const hat = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(10, { name: 'Topi' }) })).json<Product>()
    const placed = await store.order(2)
    expect(await stockOf(store.product.code)).toBe(8)
    const before = await detail(placed)
    const form = formOf(before)
    const response = await edit(placed, { ...form, items: [{ position: 0, qty: 3, price: 45_000 }, { code: hat.code, combo: [], qty: 1, price: null }] })
    expect(response.status).toBe(200)
    const after = await detail(placed)
    expect(after.items).toMatchObject([
      { name: 'Kaos', qty: 3, price: 45_000, subtotal: 135_000, grams: 1500 },
      { name: 'Topi', qty: 1, price: 50_000, productCode: hat.code, grams: 500 },
    ])
    expect(after).toMatchObject({ subtotal: 185_000, total: 185_000 + 10_000 + before.uniqueCode, uniqueCode: before.uniqueCode, shipping: { grams: 2000 } })
    expect(await stockOf(store.product.code)).toBe(7)
    expect(await stockOf(hat.code)).toBe(9)
    expect(after.events.at(-1)).toMatchObject({ type: 'edited', actor: expect.stringMatching(/./) })
    expect((await call(`/api/shopkit/invoice/${placed.number}?s=${placed.secret}`)).status).toBe(200)
  })

  it('gives back the stock of a removed item and refuses more than the stock left', async () => {
    const store = await readyStore(admin, 5)
    const hat = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(2, { name: 'Topi' }) })).json<Product>()
    const placed = await store.order(2)
    const form = formOf(await detail(placed))
    expect((await edit(placed, { ...form, items: [{ position: 0, qty: 6, price: 50_000 }] })).status).toBe(422) // 3 left + 2 of this order
    expect((await edit(placed, { ...form, items: [{ position: 0, qty: 5, price: 50_000 }] })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(0)
    expect((await edit(placed, { ...form, items: [{ code: hat.code, combo: [], qty: 3, price: null }] })).status).toBe(422)
    expect((await edit(placed, { ...form, items: [{ code: hat.code, combo: [], qty: 2, price: null }] })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(5)
    expect(await stockOf(hat.code)).toBe(0)
    expect((await edit(placed, { ...form, items: [] })).status).toBe(422)
    expect((await edit(placed, { ...form, items: [{ code: 'P-zzzzz', combo: [], qty: 1, price: null }] })).status).toBe(422)
  })

  it('changes the buyer, the address, and the shipping; no cost means Menunggu Ongkir', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(1)
    const form = formOf(await detail(placed))
    const first = await edit(placed, { ...form, name: 'Budi S', district: '35.07.23', address: 'Jl. Baru 9', postalCode: '', shippingName: 'Kargo', shippingCost: null })
    expect(await first.json()).toEqual({ ok: true })
    let order = await detail(placed)
    expect(order).toMatchObject({ buyer: { name: 'Budi S' }, address: { line: 'Jl. Baru 9' }, paymentStatus: 'awaiting_shipping_cost', total: null, shipping: { name: 'Kargo', cost: null } })
    expect(order.address?.region).toContain('Pakis')
    expect((await edit(placed, { ...formOf(order), district: '35.07.23', shippingCost: 20_000 })).status).toBe(200)
    order = await detail(placed)
    expect(order).toMatchObject({ paymentStatus: 'unpaid', shipping: { cost: 20_000 } })
    expect(order.total).toBe(50_000 + 20_000 + order.uniqueCode)
    expect((await edit(placed, { ...formOf(order), pickup: true })).status).toBe(200)
    order = await detail(placed)
    expect(order).toMatchObject({ address: null, shipping: { pickup: true, name: 'Ambil di Toko', cost: 0 } })
    expect((await edit(placed, { ...formOf(order), pickup: false, district: '99.99.99' })).status).toBe(422)
  })

  it('only while unpaid and not sent', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(1)
    const form = formOf(await detail(placed))
    await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })
    expect((await edit(placed, form)).status).toBe(409)
    expect((await edit({ ...placed, number: 'TB-000' }, form)).status).toBe(404)
    expect((await edit(placed, { nonsense: true })).status).toBe(400)
  })
})
