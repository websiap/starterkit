import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated, StoreInvoice } from './order'
import type { DiscountInput } from './discount-form'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
const payment = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body })
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const invoice = async (o: OrderCreated) => (await call(`/api/shopkit/invoice/${o.number}?s=${o.secret}`)).json<StoreInvoice>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const ask = (o: OrderCreated) => call(`/api/shopkit/invoice/${o.number}/refund`, { method: 'POST', ip: '203.0.113.61', body: { secret: o.secret, reason: 'Ukurannya tidak pas.' } })
const outbox = () => inMain((sql) => sql.exec<{ ref: string; text_body: string }>('SELECT ref, text_body FROM mail_outbox ORDER BY id').toArray())
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
})

describe('Refund Order', () => {
  it('refunds the total, the total less shipping, or a custom value; stock stays taken', async () => {
    const { order, product } = await readyStore(admin, 10)
    const placed = [await order(1), await order(1, '203.0.113.51'), await order(1, '203.0.113.52')]
    for (const o of placed) await payment(o, { action: 'paid', sendEmail: false })
    const totals = await Promise.all(placed.map(async (o) => (await detail(o)).total!))
    expect(await stockOf(product.code)).toBe(7)

    expect((await payment(placed[0]!, { action: 'refund', mode: 'total', reason: 'Stok rusak', sendEmail: false })).status).toBe(200)
    expect((await payment(placed[1]!, { action: 'refund', mode: 'minus_shipping', reason: 'Batal', sendEmail: false })).status).toBe(200)
    expect((await payment(placed[2]!, { action: 'refund', mode: 'custom', amount: totals[2]! + 1, reason: 'Sebagian' })).status).toBe(422)
    expect((await payment(placed[2]!, { action: 'refund', mode: 'custom', amount: 20_000, reason: '' })).status).toBe(422)
    expect((await payment(placed[2]!, { action: 'refund', mode: 'custom', amount: 20_000, reason: 'Sebagian', sendEmail: false })).status).toBe(200)

    const refunded = await Promise.all(placed.map(detail))
    expect(refunded.map((o) => [o.paymentStatus, o.refund?.amount])).toEqual([
      ['refunded', totals[0]], ['refunded', totals[1]! - 10_000], ['refunded', 20_000],
    ])
    expect(refunded[0]!.refund).toMatchObject({ note: 'Stok rusak' })
    expect(refunded[0]!.events.at(-1)).toMatchObject({ type: 'refunded', actor: 'owner' })
    expect(await stockOf(product.code)).toBe(7) // Berdu's rule: a refund never gives stock back
    expect((await invoice(placed[2]!)).refunded).toBe(20_000)
    expect((await payment(placed[0]!, { action: 'refund', mode: 'total', reason: 'Lagi' })).status).toBe(409)
  })

  it('Batalkan Refund puts the order back to Terbayar', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    expect((await payment(placed, { action: 'cancel_refund' })).status).toBe(409)
    await payment(placed, { action: 'paid', sendEmail: false })
    await payment(placed, { action: 'refund', mode: 'total', reason: 'Salah klik', sendEmail: false })
    expect((await payment(placed, { action: 'cancel_refund' })).status).toBe(200)
    const back = await detail(placed)
    expect(back).toMatchObject({ paymentStatus: 'paid', refund: null })
    expect(back.events.at(-1)).toMatchObject({ type: 'refund_cancelled' })
  })

  it("answers a buyer's request: Refund Order, or Tolak Refund with a reason and an email", async () => {
    const { order } = await readyStore(admin)
    const one = await order(1)
    const two = await order(1, '203.0.113.51')
    for (const o of [one, two]) { await payment(o, { action: 'paid', sendEmail: false }); expect((await ask(o)).status).toBe(200) }
    await mailOn()

    expect((await payment(one, { action: 'reject_refund', reason: '' })).status).toBe(422)
    expect((await payment(one, { action: 'reject_refund', reason: 'Barang sudah dipakai' })).status).toBe(200)
    expect((await detail(one)).paymentStatus).toBe('refund_rejected')
    expect((await payment(one, { action: 'reject_refund', reason: 'Lagi' })).status).toBe(409)

    expect((await payment(two, { action: 'refund', mode: 'total', reason: 'Disetujui' })).status).toBe(200)
    const mail = await outbox()
    expect(mail.map((m) => m.ref.split(':').at(-1))).toEqual(['order_refund_rejected', 'order_refunded'])
    expect(mail[0]!.text_body).toContain('Barang sudah dipakai')
    expect(mail[1]!.text_body).toContain('Disetujui')
    expect(mail[1]!.text_body).toMatch(/Rp\d/)

    // A rejected request can still be refunded later.
    expect((await payment(one, { action: 'refund', mode: 'total', reason: 'Akhirnya disetujui', sendEmail: false })).status).toBe(200)
  })

  it('Total Dikurangi Ongkir takes off only the shipping the buyer paid', async () => {
    const { courier, product } = await readyStore(admin)
    const discount = await call('/api/admin/shopkit/discounts', { method: 'POST', cookie: admin, body: {
      name: 'Gratis Ongkir', type: 'free_shipping', value: 0, maxAmount: null, freeProduct: null, minTotal: null, minQty: null, payment: null,
      customerIds: [], groupIds: [], productIds: [], catalogIds: [], categoryIds: [], startsAt: null, endsAt: null, code: '', maxUses: null,
      maxPerCustomer: null, stackable: true, active: true, tags: [], notes: '' } satisfies DiscountInput })
    expect(discount.status).toBe(201)
    const checkout = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.70', body: {
      ...BUYER, lines: [{ code: product.code, combo: [], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 50_000,
    } })
    expect(checkout.status).toBe(201)
    const free = await checkout.json<OrderCreated>()
    await payment(free, { action: 'paid', sendEmail: false })
    const total = (await detail(free)).total!
    await payment(free, { action: 'refund', mode: 'minus_shipping', reason: 'Batal', sendEmail: false })
    expect((await detail(free)).refund?.amount).toBe(total) // shipping was free: nothing to keep back
  })
})
