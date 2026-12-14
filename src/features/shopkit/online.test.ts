import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminOrder, CheckoutPreview, OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import type { PaymentSettingsView } from './payment'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Duitku is played by a mock of `fetch`: what it was sent, and what it answers about each transaction.
const CODE = 'DS12345', KEY = 'abcdef0123456789abcdef0123456789'
const PAGE = 'https://app-sandbox.duitku.com/redirect_checkout?reference=DREF1'
type Sent = { url: string; headers: Headers; body: Record<string, unknown> }
let sent: Sent[] = []
let status: { statusCode: string; amount?: string } | 'down' = { statusCode: '01' }
let invoice: () => Response = () => Response.json({ statusCode: '00', reference: 'DREF1', paymentUrl: PAGE })
function duitku() {
  sent = []; status = { statusCode: '01' }
  invoice = () => Response.json({ statusCode: '00', reference: 'DREF1', paymentUrl: PAGE })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (!new URL(url).hostname.endsWith('duitku.com')) throw new Error(`unexpected request to ${url}`)
    sent.push({ url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Record<string, unknown> })
    if (url.endsWith('/createInvoice')) return invoice()
    if (url.endsWith('/transactionStatus')) return status === 'down' ? new Response('Bad Gateway', { status: 502 }) : Response.json({ reference: 'DREF1', ...status })
    return Response.json({ responseCode: '00', paymentFee: [{ paymentName: 'QRIS' }, { paymentName: 'BCA VA' }] })
  })
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const md5 = async (text: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(text)))
const hmac = async (text: string, key = KEY) => hex(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(text)))

const main = () => env.DB.get(env.DB.idFromName('main'))
const inMain = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => query(state.storage.sql))
const runAlarm = () => runInDurableObject(main(), (instance) => (instance as unknown as { alarm(): Promise<void> }).alarm())
const payments = () => inMain((sql) => sql.exec<{ merchant_order_id: string; amount: number; status: string }>('SELECT merchant_order_id, amount, status FROM shopkit_online_payments ORDER BY id').toArray())

let admin = ''
let store: Awaited<ReturnType<typeof readyStore>>
const paymentSettings = (body: object) => call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body })
const keys = () => call('/api/admin/settings/shopkit-duitku', { method: 'PUT', cookie: admin, body: { changes: { 'shopkit.duitkuMerchantCode': CODE, 'shopkit.duitkuApiKey': KEY, 'shopkit.duitkuMode': 'sandbox' } } })

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  store = await readyStore(admin)
  expect((await keys()).status).toBe(200)
  const now = await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<PaymentSettingsView>()
  expect(now.duitku).toBe('sandbox')
  expect((await paymentSettings({ ...now, online: true })).status).toBe(200)
  duitku()
})
afterEach(() => { vi.restoreAllMocks() })

const checkout = (extra: object = {}) => call('/api/shopkit/checkout', { method: 'POST', body: {
  ...BUYER, lines: [{ code: store.product.code, combo: [], qty: 1 }], shipping: `courier:${store.courier.id}`, payment: 'online', expectedTotal: 60_000, ...extra,
} })
const order = async () => { const r = await checkout(); expect(r.status).toBe(201); return r.json<OrderCreated>() }
const online = (o: OrderCreated, body: object = {}) => call(`/api/shopkit/invoice/${o.number}/online`, { method: 'POST', body: { secret: o.secret, ...body } })
const started = async () => { const o = await order(); expect(await (await online(o)).json()).toEqual({ url: PAGE }); return { o, id: (await payments())[0]!.merchant_order_id } }
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const staff = (o: OrderCreated, body: object) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body })
const stock = () => inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM shopkit_stock_rules').one().stock)

/** Duitku's callback as its servers send it: a form post without an Origin. */
async function callback(id: string, amount = 60_000, extra: Record<string, string> = {}) {
  const fields = { merchantCode: CODE, amount: String(amount), merchantOrderId: id, resultCode: '00', reference: 'DREF1', signature: await hmac(`${CODE}${amount}${id}`), ...extra }
  return exports.default.fetch(new Request('http://example.com/api/webhook/duitku', { method: 'POST', body: new URLSearchParams(fields) }))
}

describe('pembayaran online', () => {
  it('is offered only when it is on and the keys are there, and takes Rp10.000 or more', async () => {
    const preview = async () => (await (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines: [{ code: store.product.code, combo: [], qty: 1 }], district: BUYER.district } })).json<CheckoutPreview>()).payments.online
    expect(await preview()).toBe(true)
    // Changing the merchant code removes the key that belonged to the old one.
    await call('/api/admin/settings/shopkit-duitku', { method: 'PUT', cookie: admin, body: { changes: { 'shopkit.duitkuMerchantCode': 'DS99999' } } })
    expect(await preview()).toBe(false)
    expect((await checkout()).status).toBe(422)
    await keys()
    await inMain((sql) => { sql.exec('UPDATE shopkit_price_rules SET price = 5000'); sql.exec('UPDATE shopkit_courier_rates SET price = 1000') })
    const small = await checkout({ expectedTotal: 6_000 })
    expect(small.status).toBe(422)
    expect(await small.json()).toMatchObject({ errors: { payment: expect.stringContaining('minimal') as string } })
  })

  it('opens one signed payment page for the order, without kode unik, and reuses it', async () => {
    const { o, id } = await started()
    const placed = await detail(o)
    expect(placed).toMatchObject({ paymentMethod: 'online', paymentStatus: 'unpaid', uniqueCode: 0, total: 60_000 })
    expect(id).toMatch(new RegExp(`^${o.number}-[0-9a-f]{8}$`))
    const request = sent[0]!
    expect(request.url).toBe('https://api-sandbox.duitku.com/api/merchant/createInvoice')
    expect(request.headers.get('x-duitku-signature')).toBe(await hmac(CODE + request.headers.get('x-duitku-timestamp')))
    expect(request.body).toMatchObject({ merchantOrderId: id, paymentAmount: 60_000, email: BUYER.email, callbackUrl: 'http://example.com/api/webhook/duitku' })
    expect(request.body.expiryPeriod as number).toBeLessThanOrEqual(1440)
    expect(await (await online(o)).json()).toEqual({ url: PAGE })
    expect(sent).toHaveLength(1)
    // Only for whoever holds the invoice link.
    expect((await online({ ...o, secret: 'wrong' })).status).toBe(404)
  })

  it('answers an error when Duitku refuses, or sends the buyer anywhere but Duitku', async () => {
    const o = await order()
    invoice = () => new Response('Minimum Payment 10000', { status: 400 })
    const refused = await online(o)
    expect(refused.status).toBe(502)
    expect(await refused.text()).not.toContain('Minimum')
    invoice = () => Response.json({ statusCode: '00', reference: 'X', paymentUrl: 'https://duitku.com.evil.example/pay' })
    expect((await online(o)).status).toBe(502)
    expect((await payments()).map((p) => p.status)).toEqual(['failed', 'failed'])
    expect((await detail(o)).events.filter((e) => e.type === 'online_failed')).toHaveLength(2)
  })

  it('marks the order paid once on a callback that Duitku confirms, and takes the stock', async () => {
    const { o, id } = await started()
    status = { statusCode: '00', amount: '60000' }
    expect(await (await callback(id)).text()).toBe('OK')
    expect((await callback(id)).status).toBe(200)
    const paid = await detail(o)
    expect(paid).toMatchObject({ paymentStatus: 'paid', paymentMethod: 'online' })
    expect(paid.events.filter((e) => e.type === 'paid')).toHaveLength(1)
    expect(await stock()).toBe(4)
    expect((await online(o)).status).toBe(409)
  })

  it('takes the older MD5 signature, and refuses a wrong one without asking Duitku', async () => {
    const { o, id } = await started()
    sent = []; status = { statusCode: '00', amount: '60000' }
    expect((await callback(id, 60_000, { signature: await hmac(`${CODE}60000${id}`, 'other key') })).status).toBe(400)
    expect((await callback(id, 60_000, { signature: '' })).status).toBe(400)
    expect((await callback(id, 60_000, { merchantCode: 'DS1' })).status).toBe(400)
    expect(sent).toHaveLength(0)
    expect((await callback('unknown-1')).status).toBe(404)
    expect((await callback(id, 60_000, { signature: await md5(`${CODE}60000${id}${KEY}`) })).status).toBe(200)
    expect((await detail(o)).paymentStatus).toBe('paid')
  })

  it('believes Duitku, not the callback: unpaid stays unpaid, and no answer asks for another callback', async () => {
    const { o, id } = await started()
    expect((await callback(id)).status).toBe(200)
    expect((await detail(o)).paymentStatus).toBe('unpaid')
    status = 'down'
    expect((await callback(id)).status).toBe(503)
    expect((await detail(o)).paymentStatus).toBe('unpaid')
  })

  it('settles when the buyer comes back, also without a callback', async () => {
    const { o } = await started()
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: false })
    status = { statusCode: '00', amount: '60000' }
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: true })
    expect((await detail(o)).paymentStatus).toBe('paid')
  })

  it('finds a lost payment from the alarm, also when the order already expired', async () => {
    const { o } = await started()
    await inMain((sql) => { sql.exec('UPDATE shopkit_orders SET expires_at = 1'); sql.exec('UPDATE shopkit_online_payments SET check_at = 1, expires_at = 1') })
    status = 'down'
    await runAlarm()
    expect((await detail(o)).paymentStatus).toBe('expired')
    expect((await payments())[0]!.status).toBe('pending')
    await inMain((sql) => sql.exec('UPDATE shopkit_online_payments SET check_at = 1'))
    status = { statusCode: '00', amount: '60000' }
    await runAlarm()
    expect((await detail(o)).paymentStatus).toBe('paid')
    expect(await stock()).toBe(4)
  })

  it('gives up on a transaction nobody paid', async () => {
    await started()
    await inMain((sql) => sql.exec('UPDATE shopkit_online_payments SET check_at = 1, expires_at = 1'))
    await runAlarm()
    expect((await payments())[0]!.status).toBe('expired')
    expect(await inMain((sql) => sql.exec('SELECT 1 FROM shopkit_online_payments WHERE check_at IS NOT NULL').toArray())).toEqual([])
  })

  it('keeps asking while Duitku does not answer, tells staff, and still finds the payment later', async () => {
    const { o } = await started()
    status = 'down'
    for (let i = 0; i < 8; i++) {
      await inMain((sql) => sql.exec('UPDATE shopkit_online_payments SET check_at = 1'))
      await runAlarm()
    }
    expect((await payments())[0]!.status).toBe('pending')
    const next = await inMain((sql) => sql.exec<{ check_at: number }>('SELECT check_at FROM shopkit_online_payments').one().check_at)
    expect(next - Date.now()).toBeLessThanOrEqual(60 * 60_000)
    expect((await detail(o)).events.filter((e) => e.type === 'online_unchecked')).toHaveLength(1)
    // The buyer's Cek Status still asks about it.
    status = { statusCode: '00', amount: '60000' }
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: true })
    expect((await detail(o)).paymentStatus).toBe('paid')
  })

  it('tells staff when a payment for an expired order takes stock that was sold since', async () => {
    const { o } = await started()
    await inMain((sql) => { sql.exec('UPDATE shopkit_orders SET expires_at = 1'); sql.exec('UPDATE shopkit_online_payments SET check_at = 1, expires_at = 1') })
    status = 'down'
    await runAlarm()
    expect((await detail(o)).paymentStatus).toBe('expired')
    await inMain((sql) => { sql.exec('UPDATE shopkit_stock_rules SET stock = 0'); sql.exec('UPDATE shopkit_online_payments SET check_at = 1') })
    status = { statusCode: '00', amount: '60000' }
    await runAlarm()
    const paid = await detail(o)
    expect(paid.paymentStatus).toBe('paid')
    expect(await stock()).toBe(-1)
    expect(paid.events.find((e) => e.type === 'online_oversold')?.detail).toContain('stok -1')
  })

  it('says nothing about stock when the order still had it', async () => {
    const { o, id } = await started()
    status = { statusCode: '00', amount: '60000' }
    await callback(id)
    const paid = await detail(o)
    expect(paid.paymentStatus).toBe('paid')
    expect(paid.events.some((e) => e.type === 'online_oversold')).toBe(false)
  })

  it('never drops money that does not fit: wrong total, cancelled order, second payment', async () => {
    const { o, id } = await started()
    status = { statusCode: '00', amount: '60000' }
    expect((await staff(o, { action: 'total', total: 75_000 })).status).toBe(200)
    await callback(id)
    const wrong = await detail(o)
    expect(wrong.paymentStatus).toBe('confirmable')
    expect(wrong.events.some((e) => e.type === 'online_mismatch')).toBe(true)

    const b = await order()
    await online(b)
    const second = (await payments())[1]!.merchant_order_id
    await call(`/api/shopkit/invoice/${b.number}/cancel`, { method: 'POST', body: { secret: b.secret } })
    await callback(second)
    expect((await detail(b)).paymentStatus).toBe('refund_requested')

    const c = await order()
    await online(c)
    const third = (await payments())[2]!.merchant_order_id
    await staff(c, { action: 'paid' })
    await callback(third)
    const twice = await detail(c)
    expect(twice.paymentStatus).toBe('paid')
    expect(twice.events.some((e) => e.type === 'online_extra')).toBe(true)
  })

  it('lets staff change the method: kode unik only for a transfer, and an open page still pays the order', async () => {
    const { o, id } = await started()
    expect((await staff(o, { action: 'method', method: 'transfer' })).status).toBe(200)
    const transfer = await detail(o)
    expect(transfer.paymentMethod).toBe('transfer')
    expect(transfer.total).toBe(60_000 + transfer.uniqueCode)
    expect(transfer.uniqueCode).toBeGreaterThan(0)
    expect((await online(o)).status).toBe(409)
    status = { statusCode: '00', amount: '60000' }
    await callback(id)
    expect(await detail(o)).toMatchObject({ paymentStatus: 'paid', paymentMethod: 'online', uniqueCode: 0, total: 60_000 })
  })

  it('tests the stored credentials, and never shows the key', async () => {
    const result = await (await call('/api/admin/shopkit/payment/test', { method: 'POST', cookie: admin })).json<{ ok: boolean; message: string }>()
    expect(result.ok).toBe(true)
    expect(result.message).toContain('QRIS, BCA VA')
    expect(sent[0]!.url).toMatch(/^https:\/\/sandbox\.duitku\.com\//)
    for (const path of ['/api/admin/shopkit/payment', '/api/admin/settings']) expect(await (await call(path, { cookie: admin })).text()).not.toContain(KEY)
  })
})
