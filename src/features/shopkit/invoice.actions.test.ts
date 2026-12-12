import { env, runInDurableObject } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { OrderCreated, StoreInvoice } from './order'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), Array(16).fill(1)))
const invoice = async (o: OrderCreated) => (await call(`/api/shopkit/invoice/${o.number}?s=${o.secret}`)).json<StoreInvoice & { payment: unknown }>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
/** Staff confirming a payment comes with the order pages (Phase 5); until then tests set the status directly. */
const markPaid = (number: string) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (instance) => {
  (instance as unknown as { ctx: DurableObjectState }).ctx.storage.sql.exec("UPDATE shopkit_orders SET payment_status = 'paid' WHERE number = ?", number)
})
const accountId = async () => String((await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<{ accounts: { id: number }[] }>()).accounts[0]!.id)
const setGeneral = async (patch: Record<string, unknown>) => {
  const general = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<Record<string, unknown>>()
  expect((await call('/api/admin/shopkit/general', { method: 'PUT', cookie: admin, body: { ...general, ...patch } })).status).toBe(200)
}

function report(o: OrderCreated, fields: Record<string, string>, proof?: Uint8Array, ip = '203.0.113.60') {
  const form = new FormData()
  for (const [key, value] of Object.entries({ secret: o.secret, ...fields })) form.append(key, value)
  if (proof) form.append('file', new File([proof as Uint8Array<ArrayBuffer>], 'bukti.webp', { type: 'image/webp' }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/shopkit/invoice/${o.number}/payment`, { method: 'POST', headers: { Origin: ORIGIN, 'CF-Connecting-IP': ip }, body: form }))
}
const action = (o: OrderCreated, name: 'cancel' | 'refund', body: Record<string, unknown> = {}) =>
  call(`/api/shopkit/invoice/${o.number}/${name}`, { method: 'POST', body: { secret: o.secret, ...body }, ip: '203.0.113.61' })

describe('Konfirmasi Pembayaran', () => {
  it('records the transfer with its proof and shows Menunggu Konfirmasi; reduces stock when the store says so', async () => {
    await setGeneral({ reduceStockOn: 'buyer_confirm' })
    const { product, order } = await readyStore(admin)
    const placed = await order(2)
    expect(await stockOf(product.code)).toBe(5)
    const before = await invoice(placed)
    const fields = { transferDate: '2026-12-13', accountId: await accountId(), fromBank: 'BRI', fromName: 'Budi S', amount: String(before.total) }
    const response = await report(placed, fields, WEBP)
    expect(response.status).toBe(200)
    const after = await invoice(placed)
    expect(after.paymentStatus).toBe('confirmable')
    expect(after.payment).toMatchObject({ transferDate: '2026-12-13', toBank: 'BCA', toNumber: '1234567890', fromBank: 'BRI', fromName: 'Budi S', amount: before.total, proof: expect.stringMatching(/^m-[0-9a-f]{32}\.webp$/) })
    expect((await call(`/media/${(after.payment as { proof: string }).proof}`)).status).toBe(200)
    expect(await stockOf(product.code)).toBe(3)
    expect((await report(placed, fields)).status).toBe(409)
  })

  it('refuses a wrong link, a bad form, and too many reports', async () => {
    const { order } = await readyStore(admin)
    const placed = await order()
    const fields = { transferDate: '2026-12-13', accountId: '999', fromBank: '', fromName: 'Budi', amount: '0' }
    expect((await report({ ...placed, secret: 'salah' }, { ...fields, accountId: await accountId(), fromBank: 'BRI', amount: '1' })).status).toBe(404)
    const bad = await report(placed, { ...fields, transferDate: '2999-01-01' })
    expect(bad.status).toBe(422)
    expect(Object.keys((await bad.json<{ errors: Record<string, string> }>()).errors).sort()).toEqual(['amount', 'fromBank', 'transferDate'])
    const unknown = await report(placed, { transferDate: '2026-12-13', accountId: '999', fromBank: 'BRI', fromName: 'Budi', amount: '60000' })
    expect(await unknown.json()).toEqual({ errors: { accountId: 'Pilih rekening tujuan.' } })
    const good = { transferDate: '2026-12-13', accountId: await accountId(), fromBank: 'BRI', fromName: 'Budi', amount: '60000' }
    // Every report that reaches the store counts, also one with a wrong link or for an order already reported.
    for (let i = 0; i < 8; i++) expect([200, 404, 409]).toContain((await report(i % 2 ? placed : { ...placed, secret: 'x' }, good, undefined, '198.51.100.20')).status)
    expect((await report(placed, good, undefined, '198.51.100.20')).status).toBe(429)
  })
})

describe('Batalkan Pesanan and Minta Refund', () => {
  it('cancels an unpaid order, gives its stock back, and frees nothing else', async () => {
    const { product, order } = await readyStore(admin)
    const placed = await order(2)
    expect(await stockOf(product.code)).toBe(3)
    expect((await action(placed, 'cancel')).status).toBe(200)
    expect((await invoice(placed)).paymentStatus).toBe('cancelled')
    expect(await stockOf(product.code)).toBe(5)
    expect((await action(placed, 'cancel')).status).toBe(409)
    const history = await (await call('/api/admin/shopkit/stock-history', { cookie: admin })).json<{ items: { reason: string; change: number; ref: string }[] }>()
    expect(history.items[0]).toMatchObject({ reason: 'restore', change: 2, ref: placed.number })
  })

  it('takes a refund request only after payment', async () => {
    const { order } = await readyStore(admin)
    const placed = await order()
    expect((await action(placed, 'refund', { reason: 'Barang tidak jadi dipakai.' })).status).toBe(409)
    await markPaid(placed.number)
    expect((await action(placed, 'cancel')).status).toBe(409)
    expect((await action(placed, 'refund', { reason: '' })).status).toBe(422)
    expect((await action(placed, 'refund', { reason: 'Barang tidak jadi dipakai.' })).status).toBe(200)
    expect(await invoice(placed)).toMatchObject({ paymentStatus: 'refund_requested', refundReason: 'Barang tidak jadi dipakai.' })
  })
})

describe('/konfirmasi', () => {
  it('finds the invoice link from the order number and the email or phone, and limits guesses', async () => {
    const { order } = await readyStore(admin)
    const placed = await order()
    const lookup = (number: string, contact: string, ip = '203.0.113.70') => call('/api/shopkit/order-lookup', { method: 'POST', body: { number, contact }, ip })
    expect(await (await lookup(placed.number, 'BUDI@example.com')).json()).toEqual({ url: placed.url })
    expect(await (await lookup(` #${placed.number} `, '+62 812-3456-7890')).json()).toEqual({ url: placed.url })
    expect((await lookup(placed.number, 'orang@lain.com')).status).toBe(404)
    for (let i = 0; i < 8; i++) await lookup('X', 'y', '198.51.100.30')
    expect((await lookup(placed.number, BUYER.email, '198.51.100.30')).status).toBe(429)
  })
})
