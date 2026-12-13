import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AdminOrder, OrderSummary } from './order'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const list = async (query = '') => {
  const response = await call(`/api/admin/shopkit/orders${query ? `?${query}` : ''}`, { cookie: admin })
  expect(response.status).toBe(200)
  return response.json<ListPage<OrderSummary>>()
}
const numbers = async (query = '') => (await list(query)).items.map((o) => o.number).sort()

describe('order list (staff)', () => {
  it('needs a staff session', async () => {
    expect((await call('/api/admin/shopkit/orders')).status).toBe(401)
    expect((await call('/api/admin/shopkit/orders/TB-1')).status).toBe(401)
  })

  it('lists orders newest first and sorts them into Berdu’s tabs', async () => {
    const store = await readyStore(admin, 20)
    const unpaid = await store.order(1)
    const cancelled = await store.order(2)
    expect((await call(`/api/shopkit/invoice/${cancelled.number}/cancel`, { method: 'POST', body: { secret: cancelled.secret } })).status).toBe(200)

    const all = await list()
    expect(all.total).toBe(2)
    expect(all.items[0]).toMatchObject({ number: cancelled.number, name: 'Budi', total: expect.any(Number), payment_status: 'cancelled', shipping_status: 'unshipped', item_count: 2 })
    expect(all.items[1]!.number).toBe(unpaid.number)

    expect(await numbers('tab=active')).toEqual([unpaid.number])
    expect(await numbers('tab=unpaid')).toEqual([unpaid.number])
    expect(await numbers('tab=failed')).toEqual([cancelled.number])
    expect(await numbers('tab=paid')).toEqual([])
    expect(await numbers('tab=unshipped')).toEqual([])
    expect(await numbers('tab=nonsense')).toEqual([cancelled.number, unpaid.number].sort())
    expect(await numbers('payment=cancelled')).toEqual([cancelled.number])
  })

  it('searches by number, name, email, and phone, and filters by date', async () => {
    const store = await readyStore(admin, 20)
    const placed = await store.order(1)
    for (const q of [placed.number, 'budi', 'BUDI@EXAMPLE', '3456 7890']) expect(await numbers(`q=${encodeURIComponent(q)}`)).toEqual([placed.number])
    expect(await numbers('q=siti')).toEqual([])
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(Date.now())
    expect(await numbers(`from=${today}&to=${today}`)).toEqual([placed.number])
    expect(await numbers('from=2099-01-01')).toEqual([])
    expect(await numbers('to=2000-01-01')).toEqual([])
  })
})

describe('order detail (staff)', () => {
  it('shows the order with its costs, Laba, invoice link, buyer report, and Riwayat', async () => {
    const store = await readyStore(admin, 20, { priceRules: [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: 30_000 }] })
    const placed = await store.order(3)
    expect((await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).status).toBe(200)
    const order = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    expect(order).toMatchObject({
      number: placed.number, invoiceUrl: placed.url, paymentStatus: 'unpaid', shippingStatus: 'unshipped', stockStatus: 'reduced', paymentMethod: 'transfer',
      buyer: { name: 'Budi', email: 'budi@example.com', phone: '0812 3456 7890' }, address: { line: 'Jl. Mawar 1', postalCode: '60221' },
      shipping: { name: 'Kurir Kota', cost: 10_000, grams: 1500 }, subtotal: 150_000, payments: [],
      items: [{ name: 'Kaos', variant: '', qty: 3, price: 50_000, cost: 30_000, subtotal: 150_000, productCode: store.product.code }],
      profit: { total: 60_000, missingCost: 0 },
    })
    expect(order.address?.region).toContain('Karang Pilang')
    expect(order.events.map((e) => e.type)).toEqual(['created'])

    expect((await call('/api/admin/shopkit/orders/TB-000', { cookie: admin })).status).toBe(404)
  })

  it('counts items without a modal price apart in Laba', async () => {
    const store = await readyStore(admin, 20)
    const placed = await store.order(1)
    const order = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    expect(order.profit).toEqual({ total: 0, missingCost: 1 })
  })

  it('keeps a staff note and records who wrote it', async () => {
    const store = await readyStore(admin, 20)
    const placed = await store.order(1)
    const path = `/api/admin/shopkit/orders/${placed.number}/note`
    expect((await call(path, { method: 'PUT', cookie: admin, body: { note: 'x'.repeat(2001) } })).status).toBe(422)
    expect((await call(path, { method: 'PUT', cookie: admin, body: { note: 'Minta bungkus kado.' } })).status).toBe(200)
    const order = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    expect(order.staffNote).toBe('Minta bungkus kado.')
    expect(order.events.at(-1)).toMatchObject({ type: 'note', actor: expect.stringMatching(/./) })
    expect((await call('/api/admin/shopkit/orders/TB-000/note', { method: 'PUT', cookie: admin, body: { note: 'a' } })).status).toBe(404)
  })
})
