import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated, StoreInvoice } from './order'
import type { Courier } from './shipping'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const act = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body })
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const invoice = async (o: OrderCreated) => (await call(`/api/shopkit/invoice/${o.number}?s=${o.secret}`)).json<StoreInvoice>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const setGeneral = async (patch: Record<string, unknown>) => {
  const general = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<Record<string, unknown>>()
  expect((await call('/api/admin/shopkit/general', { method: 'PUT', cookie: admin, body: { ...general, ...patch } })).status).toBe(200)
}
async function reportTransfer(o: OrderCreated, amount: number) {
  const accounts = (await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<{ accounts: { id: number }[] }>()).accounts
  const form = new FormData()
  for (const [key, value] of Object.entries({ secret: o.secret, transferDate: '2026-12-13', accountId: String(accounts[0]!.id), fromBank: 'BRI', fromName: 'Budi', amount: String(amount) })) form.append(key, value)
  const response = await exports.default.fetch(new Request(`${ORIGIN}/api/shopkit/invoice/${o.number}/payment`, { method: 'POST', headers: { Origin: ORIGIN }, body: form }))
  expect(response.status).toBe(200)
}

describe('payment actions (staff)', () => {
  it('Tandai Terbayar: paid, with the time and who did it; stock taken then when the store says so', async () => {
    await setGeneral({ reduceStockOn: 'staff_confirm' })
    const store = await readyStore(admin, 10)
    const placed = await store.order(2)
    expect(await stockOf(store.product.code)).toBe(10)
    expect((await act(placed, { action: 'paid' })).status).toBe(200)
    const order = await detail(placed)
    expect(order).toMatchObject({ paymentStatus: 'paid', stockStatus: 'reduced', paidAt: expect.any(Number) })
    expect(order.events.at(-1)).toMatchObject({ type: 'paid', actor: expect.stringMatching(/./) })
    expect(await stockOf(store.product.code)).toBe(8)
    expect((await act(placed, { action: 'paid' })).status).toBe(409)
    expect((await act({ ...placed, number: 'TB-000' }, { action: 'paid' })).status).toBe(404)
    expect((await act(placed, { action: 'nonsense' })).status).toBe(400)
  })

  it('Konfirmasi Pembayaran accepts the buyer’s report; Belum Dibayar rejects it and lets the buyer report again', async () => {
    const store = await readyStore(admin, 10)
    const first = await store.order(1)
    const total = (await invoice(first)).total!
    await reportTransfer(first, total)
    expect((await act(first, { action: 'paid' })).status).toBe(200)
    expect((await detail(first)).payments[0]!.status).toBe('accepted')

    const second = await store.order(1)
    await reportTransfer(second, 1000)
    expect((await act(second, { action: 'reject_report' })).status).toBe(200)
    const order = await detail(second)
    expect(order.paymentStatus).toBe('unpaid')
    expect(order.payments[0]!.status).toBe('rejected')
    expect((await invoice(second)).can.report).toBe(true)
    expect((await act(second, { action: 'reject_report' })).status).toBe(409)
  })

  it('Tolak Order needs a reason and gives the stock back; a paid order cannot be refused', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(3)
    expect(await stockOf(store.product.code)).toBe(7)
    expect((await act(placed, { action: 'reject', reason: '' })).status).toBe(422)
    expect((await act(placed, { action: 'reject', reason: 'Stok di gudang rusak.' })).status).toBe(200)
    const order = await detail(placed)
    expect(order).toMatchObject({ paymentStatus: 'rejected', stockStatus: 'not_reduced' })
    expect(order.events.at(-1)).toMatchObject({ type: 'rejected', detail: 'Stok di gudang rusak.' })
    expect(await stockOf(store.product.code)).toBe(10)

    const paid = await store.order(1)
    await act(paid, { action: 'paid' })
    expect((await act(paid, { action: 'reject', reason: 'Tidak jadi.' })).status).toBe(409)
  })

  it('Tandai Expired gives the stock back; paying later takes it again', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(2)
    expect((await act(placed, { action: 'expire' })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(10)
    expect((await detail(placed)).paymentStatus).toBe('expired')
    expect((await act(placed, { action: 'expire' })).status).toBe(409)
    expect((await act(placed, { action: 'paid' })).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(8)
  })

  it('Ubah Metode switches between transfer and Bayar di Tempat, with the kode unik only on transfer', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(1)
    const before = await detail(placed)
    expect(before.uniqueCode).toBeGreaterThan(0)
    expect((await act(placed, { action: 'method', method: 'cod' })).status).toBe(200)
    expect(await detail(placed)).toMatchObject({ paymentMethod: 'cod', paymentStatus: 'cod', uniqueCode: 0, total: 60_000 })
    expect((await act(placed, { action: 'method', method: 'cod' })).status).toBe(409)
    expect((await act(placed, { action: 'method', method: 'transfer' })).status).toBe(200)
    const after = await detail(placed)
    expect(after).toMatchObject({ paymentMethod: 'transfer', paymentStatus: 'unpaid' })
    expect(after.total).toBe(60_000 + after.uniqueCode)
  })

  it('Ubah Total sets any total while unpaid and records the change', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(1)
    expect((await act(placed, { action: 'total', total: -5 })).status).toBe(422)
    expect((await act(placed, { action: 'total', total: 55_000 })).status).toBe(200)
    const order = await detail(placed)
    expect(order.total).toBe(55_000)
    expect(order.events.at(-1)).toMatchObject({ type: 'total', detail: expect.stringContaining('Rp55.000') })
    expect((await invoice(placed)).total).toBe(55_000)
  })

  it('Menunggu Ongkir: staff set the rate, and the buyer can pay', async () => {
    const store = await readyStore(admin, 10)
    const courier = await (await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: {
      name: 'Kargo', mode: 'staff', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 0, estimate: '' }],
    } })).json<Courier>()
    const response = await call('/api/shopkit/checkout', { method: 'POST', body: {
      ...BUYER, lines: [{ code: store.product.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 50_000,
    } })
    expect(response.status).toBe(201)
    const placed = await response.json<OrderCreated>()
    expect((await detail(placed)).paymentStatus).toBe('awaiting_shipping_cost')
    expect((await act(placed, { action: 'total', total: 1 })).status).toBe(409)
    expect((await act(placed, { action: 'shipping_cost', cost: 25_000 })).status).toBe(200)
    const order = await detail(placed)
    expect(order).toMatchObject({ paymentStatus: 'unpaid', shipping: { cost: 25_000 } })
    expect(order.total).toBe(75_000 + order.uniqueCode)
    expect((await act(placed, { action: 'shipping_cost', cost: 1 })).status).toBe(409)
  })
})
