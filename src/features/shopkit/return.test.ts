import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Product, StockHistoryRow } from './contract'
import type { AdminOrder, OrderCreated } from './order'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const post = (o: OrderCreated, path: string, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/${path}`, { method: 'POST', cookie: admin, body })
const ship = (o: OrderCreated, body: Record<string, unknown>) => post(o, 'shipping', body)
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const sent = (o: OrderCreated) => post(o, 'payment', { action: 'paid', sendEmail: false }).then(() => ship(o, { action: 'ship', courier: 'JNE', resi: 'JNE1', items: null, sendEmail: false }))

describe('Retur Barang', () => {
  it('returns only what was sent; Retur Diterima gives back the returned stock when ticked', async () => {
    const { order, product } = await readyStore(admin, 10)
    const placed = await order(3)
    const back = { action: 'return', courier: 'JNE', resi: 'R-1', note: 'Ukuran salah', items: [{ position: 0, qty: 1 }] }
    expect((await ship(placed, back)).status).toBe(409) // nothing sent yet
    await sent(placed)
    expect(await stockOf(product.code)).toBe(7)

    expect((await ship(placed, { ...back, items: [{ position: 0, qty: 4 }] })).status).toBe(422)
    expect((await ship(placed, { ...back, courier: '' })).status).toBe(422)
    expect((await ship(placed, back)).status).toBe(200)
    let o = await detail(placed)
    expect(o.shippingStatus).toBe('return_sent')
    expect(o.return).toMatchObject({ courier: 'JNE', resi: 'R-1', note: 'Ukuran salah', items: [{ position: 0, qty: 1 }], receivedAt: null, restocked: false })
    expect(o.events.at(-1)).toMatchObject({ type: 'return_sent' })
    expect((await ship(placed, back)).status).toBe(409) // one return per order
    expect((await ship(placed, { action: 'cancel_shipment' })).status).toBe(409)

    expect((await ship(placed, { action: 'return_received', restock: true })).status).toBe(200)
    o = await detail(placed)
    expect(o.shippingStatus).toBe('return_received')
    expect(o.return).toMatchObject({ restocked: true, receivedAt: expect.any(Number) })
    expect(await stockOf(product.code)).toBe(8)
    expect((await ship(placed, { action: 'return_received', restock: true })).status).toBe(409)

    // Kembalikan Stok then gives back only the rest, never the returned piece twice.
    expect(o.stockStatus).toBe('reduced')
    expect((await post(placed, 'stock', { action: 'restore' })).status).toBe(200)
    expect(await stockOf(product.code)).toBe(10)

    // Riwayat Stok shows each move with its reason and the order (SPEC acceptance 4).
    const history = await (await call('/api/admin/shopkit/stock-history', { cookie: admin })).json<ListPage<StockHistoryRow>>()
    expect(history.items.map((h) => [h.change, h.final, h.reason, h.ref])).toEqual([
      [2, 10, 'restore', placed.number], [1, 8, 'return', placed.number], [-3, 7, 'checkout', placed.number], [10, 10, 'edit', null],
    ])
  })

  it('Retur Semua without Kembalikan Stok leaves stock taken; a full restock frees the order', async () => {
    const { order, product } = await readyStore(admin, 10)
    const kept = await order(2)
    const freed = await order(2, '203.0.113.51')
    for (const o of [kept, freed]) await sent(o)
    await ship(kept, { action: 'delivered' })
    for (const o of [kept, freed]) expect((await ship(o, { action: 'return', courier: 'Kurir Toko', resi: '', note: '', items: null })).status).toBe(200)
    expect((await detail(kept)).return?.items).toEqual([{ position: 0, qty: 2 }])

    expect((await ship(kept, { action: 'return_received', restock: false })).status).toBe(200)
    expect(await stockOf(product.code)).toBe(6)
    expect((await ship(freed, { action: 'return_received', restock: true })).status).toBe(200)
    expect(await stockOf(product.code)).toBe(8)
    expect((await detail(freed)).stockStatus).toBe('not_reduced')
    expect((await post(freed, 'stock', { action: 'reduce' })).status).toBe(409) // the goods came back: nothing to take again
  })
})
