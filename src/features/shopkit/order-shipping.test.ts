import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated, OrderSummary, StoreInvoice } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { inMain } from './po.sample'
import type { HomeView } from './report'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const ship = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/shipping`, { method: 'POST', cookie: admin, body })
const pay = (o: OrderCreated) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const invoice = async (o: OrderCreated) => (await call(`/api/shopkit/invoice/${o.number}?s=${o.secret}`)).json<StoreInvoice>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const setGeneral = async (patch: Record<string, unknown>) => {
  const general = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<Record<string, unknown>>()
  expect((await call('/api/admin/shopkit/general', { method: 'PUT', cookie: admin, body: { ...general, ...patch } })).status).toBe(200)
}

/** A paid order with two lines: 3 × Kaos and 1 × Topi. */
async function twoLineOrder() {
  const store = await readyStore(admin, 10)
  const hat = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(10, {
    name: 'Topi', priceRules: [{ opts: [], minQty: 1, price: 20_000, compareAt: null, cost: null }],
  }) })).json<Product>()
  const response = await call('/api/shopkit/checkout', { method: 'POST', body: {
    ...BUYER, lines: [{ code: store.product.code, combo: [], qty: 3 }, { code: hat.code, combo: [], qty: 1 }], shipping: `courier:${store.courier.id}`, payment: 'transfer',
    expectedTotal: 150_000 + 20_000 + 10_000,
  } })
  expect(response.status).toBe(201)
  return { store, hat, placed: await response.json<OrderCreated>() }
}

describe('shipping actions (staff)', () => {
  it('ships only paid or COD orders; Telah Dipacking, then Kirim Semua with a resi', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(2)
    expect((await ship(placed, { action: 'pack' })).status).toBe(409)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'JNE123', items: null })).status).toBe(409)
    await pay(placed)
    expect((await ship(placed, { action: 'pack' })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('packed')
    expect((await ship(placed, { action: 'ship', courier: '', resi: 'X', items: null })).status).toBe(422)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'JNE123', items: null })).status).toBe(200)
    const order = await detail(placed)
    expect(order.shippingStatus).toBe('shipped')
    expect(order.shipments).toMatchObject([{ courier: 'JNE', resi: 'JNE123', actor: expect.stringMatching(/./), items: [{ position: 0, qty: 2 }] }])
    expect(order.items[0]!.shipped).toBe(2)
    expect(order.events.at(-1)).toMatchObject({ type: 'shipped' })
    expect((await invoice(placed)).shipments).toMatchObject([{ courier: 'JNE', resi: 'JNE123' }])
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'B', items: null })).status).toBe(409)
    const found = await (await call('/api/admin/shopkit/orders?q=JNE123', { cookie: admin })).json<ListPage<OrderSummary>>()
    expect(found.items.map((o) => o.number)).toEqual([placed.number])
  })

  it('Kirim Sebagian: Terkirim Sebagian until every item has gone', async () => {
    const { placed } = await twoLineOrder()
    await pay(placed)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'A1', items: [{ position: 0, qty: 4 }] })).status).toBe(422)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'A1', items: [{ position: 0, qty: 2 }] })).status).toBe(200)
    let order = await detail(placed)
    expect(order.shippingStatus).toBe('partial')
    expect(order.items.map((i) => i.shipped)).toEqual([2, 0])
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'A2', items: [{ position: 0, qty: 2 }] })).status).toBe(422)
    expect((await ship(placed, { action: 'ship', courier: 'SiCepat', resi: 'A2', items: null })).status).toBe(200)
    order = await detail(placed)
    expect(order.shippingStatus).toBe('shipped')
    expect(order.shipments.map((s) => s.items)).toEqual([[{ position: 0, qty: 2 }], [{ position: 0, qty: 1 }, { position: 1, qty: 1 }]])
  })

  it('Ubah Nomor Resi, Tandai Sampai, and Batalkan Pengiriman', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(1)
    await pay(placed)
    expect((await ship(placed, { action: 'delivered' })).status).toBe(409)
    await ship(placed, { action: 'ship', courier: 'JNE', resi: 'SALAH', items: null })
    const id = (await detail(placed)).shipments[0]!.id
    expect((await ship(placed, { action: 'resi', shipmentId: id, courier: 'JNE', resi: 'BENAR1' })).status).toBe(200)
    expect((await ship(placed, { action: 'resi', shipmentId: 99_999, courier: 'JNE', resi: 'X' })).status).toBe(404)
    expect((await detail(placed)).shipments[0]!.resi).toBe('BENAR1')

    expect((await ship(placed, { action: 'cancel_shipment' })).status).toBe(200)
    let order = await detail(placed)
    expect(order).toMatchObject({ shippingStatus: 'unshipped', shipments: [] })
    expect(order.items[0]!.shipped).toBe(0)

    await ship(placed, { action: 'ship', courier: 'JNE', resi: 'BARU', items: null })
    expect((await ship(placed, { action: 'delivered' })).status).toBe(200)
    order = await detail(placed)
    expect(order.shippingStatus).toBe('delivered')
    expect((await ship(placed, { action: 'cancel_shipment' })).status).toBe(409)
    const done = await (await call('/api/admin/shopkit/orders?tab=done', { cookie: admin })).json<ListPage<OrderSummary>>()
    expect(done.items.map((o) => o.number)).toEqual([placed.number])
  })

  it('takes the stock at the first shipment when "Kurangi stok ketika" is Pengiriman Order', async () => {
    await setGeneral({ reduceStockOn: 'shipment' })
    const store = await readyStore(admin, 10)
    const placed = await store.order(3)
    await pay(placed)
    expect(await stockOf(store.product.code)).toBe(10)
    const cod = await store.order(2)
    expect((await call(`/api/admin/shopkit/orders/${cod.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'method', method: 'cod' } })).status).toBe(200)
    expect((await ship(cod, { action: 'ship', courier: 'Kurir Kota', resi: '', items: null })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(8)
    expect((await detail(cod)).stockStatus).toBe('reduced')
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'P1', items: null })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(5)
    expect((await call(`/api/shopkit/invoice/${cod.number}/cancel`, { method: 'POST', body: { secret: cod.secret } })).status).toBe(409)
  })

  it('allows Refund Ditolak orders to be packed, shipped, delivered, and returned while keeping refund_requested and refunded blocked', async () => {
    const { store, placed } = await twoLineOrder()
    const requestRefund = (o: OrderCreated) => call(`/api/shopkit/invoice/${o.number}/refund`, { method: 'POST', body: { secret: o.secret, reason: 'Barang kurang pas' } })
    const rejectRefund = (o: OrderCreated) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'reject_refund', reason: 'Sudah sesuai' } })
    const refundOrder = (o: OrderCreated) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'refund', mode: 'total', amount: null, reason: 'Disetujui' } })
    const unshippedList = async () => (await (await call('/api/admin/shopkit/orders?tab=unshipped', { cookie: admin })).json<ListPage<OrderSummary>>()).items.map((o) => o.number)
    const homeUnshipped = async () => (await (await call('/api/admin/shopkit/home', { cookie: admin })).json<HomeView>()).needs?.unshipped

    await pay(placed)
    const stockAfterPaid = await stockOf(store.product.code)
    expect(stockAfterPaid).toBe(7)

    // refund_requested stays blocked and absent from Belum Dikirim.
    expect((await requestRefund(placed)).status).toBe(200)
    expect((await ship(placed, { action: 'pack' })).status).toBe(409)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'X1', items: null })).status).toBe(409)
    expect(await unshippedList()).not.toContain(placed.number)
    expect(await homeUnshipped()).toBe(0)

    // Rejecting the refund opens packing, shipping, and Belum Dikirim again.
    expect((await rejectRefund(placed)).status).toBe(200)
    expect(await unshippedList()).toContain(placed.number)
    expect(await homeUnshipped()).toBe(1)

    expect((await ship(placed, { action: 'pack' })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('packed')
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'RR1', items: [{ position: 0, qty: 2 }] })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('partial')
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'RR2', items: null })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('shipped')
    // Stock was already taken at checkout, so sending never takes it twice.
    expect(await stockOf(store.product.code)).toBe(7)
    // Turnover row gets its ready_at after shipping.
    const readyAfterShip = await inMain((sql) =>
      sql.exec<{ ready_at: number | null }>('SELECT t.ready_at FROM shopkit_turnover t JOIN shopkit_orders o ON o.id = t.order_id WHERE o.number = ?', placed.number).one().ready_at)
    expect(readyAfterShip).not.toBeNull()

    expect((await ship(placed, { action: 'delivered' })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('delivered')
    expect((await ship(placed, { action: 'return', courier: 'JNE', resi: 'RET1', note: 'Tukar', items: [{ position: 0, qty: 1 }] })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('return_sent')
    expect((await ship(placed, { action: 'return_received', restock: false })).status).toBe(200)
    expect((await detail(placed)).shippingStatus).toBe('return_received')

    // refunded stays blocked and absent from Belum Dikirim.
    const refunded = await store.order(1)
    await pay(refunded)
    expect((await refundOrder(refunded)).status).toBe(200)
    expect((await ship(refunded, { action: 'pack' })).status).toBe(409)
    expect((await ship(refunded, { action: 'ship', courier: 'JNE', resi: 'REF1', items: null })).status).toBe(409)
    expect(await unshippedList()).not.toContain(refunded.number)
    expect(await homeUnshipped()).toBe(0)
  })

  it('takes stock once when sending a Refund Ditolak order with reduceStockOn = shipment', async () => {
    await setGeneral({ reduceStockOn: 'shipment' })
    const { store, placed } = await twoLineOrder()
    await pay(placed)
    expect(await stockOf(store.product.code)).toBe(10)
    expect((await call(`/api/shopkit/invoice/${placed.number}/refund`, { method: 'POST', body: { secret: placed.secret, reason: 'Minta batal dulu' } })).status).toBe(200)
    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'reject_refund', reason: 'Ditolak' } })).status).toBe(200)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'RS1', items: [{ position: 0, qty: 2 }] })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(7)
    expect((await ship(placed, { action: 'ship', courier: 'JNE', resi: 'RS2', items: null })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(7)
  })
})
