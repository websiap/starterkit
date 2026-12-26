import { env, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { invalidateStorefront } from './cache'
import type { Editor } from './contract'
import { ORDER_MESSAGES, type OrderDetail, type PaymentSettingsView } from './order'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 5: Duitku (SPEC 9). TC-13 (callback signature, only Duitku's answer pays), TC-14 (paid once, late payment of an
// expired order). Copied from shopkit's online.test.ts: Duitku is played by a mock of `fetch`, what it was sent, and
// what it answers about each transaction.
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
const inMain = <T>(query: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => { const v = query(state.storage.sql); invalidateStorefront(state.storage.sql); return v })
const runAlarm = () => runInDurableObject(main(), (instance) => (instance as unknown as { alarm(): Promise<void> }).alarm())
const payments = () => inMain((sql) => sql.exec<{ merchant_order_id: string; amount: number; status: string }>('SELECT merchant_order_id, amount, status FROM kios_online_payments ORDER BY id').toArray())
const outbox = () => inMain((sql) => sql.exec<{ to_address: string; subject: string }>('SELECT to_address, subject FROM mail_outbox ORDER BY id').toArray())

let admin = ''
let product: Product
const keys = (changes: Record<string, unknown> = {}) => call('/api/admin/settings/kios-duitku', { method: 'PUT', cookie: admin,
  body: { changes: { 'kios.online': true, 'kios.duitkuMerchantCode': CODE, 'kios.duitkuApiKey': KEY, 'kios.duitkuMode': 'sandbox', ...changes } } })

beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  await inMain((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    sql.exec("UPDATE users SET profile_email = 'kreator@kios.test'")
  })
  expect((await keys()).status).toBe(200)
  const home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin,
    body: { pageId: home, title: 'Kelas Foto', priceType: 'fixed', price: 60000, stock: 5, askName: 'off', files: [{ kind: 'link', name: 'Kelas', url: 'https://kelas.example.com/x' }] } })
  product = (await r.json<{ product: Product }>()).product
  duitku()
})
afterEach(() => { vi.restoreAllMocks() })

type Created = { number: string; secret: string }
const checkout = (extra: object = {}) => call('/api/kios/pesanan', { method: 'POST', body: { code: product.code, quantity: 1, email: 'budi@example.com', method: 'online', consent: true, ...extra } })
const order = async () => { const r = await checkout(); expect(r.status, await r.clone().text()).toBe(201); return r.json<Created>() }
const online = (o: Created, body: object = {}) => call(`/api/kios/pesanan/${o.number}/online`, { method: 'POST', body: { secret: o.secret, ...body } })
const started = async () => { const o = await order(); expect(await (await online(o)).json()).toEqual({ url: PAGE }); return { o, id: (await payments())[0]!.merchant_order_id } }
const detail = async (o: Created) => (await call(`/api/admin/kios/pesanan/${o.number}`, { cookie: admin })).json<OrderDetail>()
const stock = () => inMain((sql) => sql.exec<{ stock: number }>('SELECT stock FROM kios_products WHERE id = ?', product.id).one().stock)

/** Duitku's callback as its servers send it: a form post without an Origin. */
async function callback(id: string, amount = 60_000, extra: Record<string, string> = {}) {
  const fields = { merchantCode: CODE, amount: String(amount), merchantOrderId: id, resultCode: '00', reference: 'DREF1', signature: await hmac(`${CODE}${amount}${id}`), ...extra }
  return exports.default.fetch(new Request('http://example.com/api/webhook/duitku', { method: 'POST', body: new URLSearchParams(fields) }))
}

describe('pembayaran online', () => {
  it('is offered only when it is on and the keys are there, and takes Rp10.000 or more', async () => {
    const offered = async () => { forgetStorefront(); return (await (await call(`/p/${product.code}/checkout`)).text()).includes('value="online"') }
    expect(await offered()).toBe(true)
    // Changing the merchant code removes the key that belonged to the old one.
    await call('/api/admin/settings/kios-duitku', { method: 'PUT', cookie: admin, body: { changes: { 'kios.duitkuMerchantCode': 'DS99999' } } })
    expect(await offered()).toBe(false)
    expect((await checkout()).status).toBe(422)
    await keys()
    await inMain((sql) => sql.exec('UPDATE kios_products SET price = 5000'))
    const small = await checkout()
    expect(small.status).toBe(422)
    expect((await small.json<{ error: string }>()).error).toBe(ORDER_MESSAGES.onlineMinimum)
  })

  it('opens one signed payment page for the order, without a unique code, and reuses it', async () => {
    const { o, id } = await started()
    expect(await detail(o)).toMatchObject({ method: 'online', status: 'pending', uniqueCode: 0, total: 60_000 })
    expect(id).toMatch(new RegExp(`^${o.number}-[0-9a-f]{8}$`))
    const request = sent[0]!
    expect(request.url).toBe('https://api-sandbox.duitku.com/api/merchant/createInvoice')
    expect(request.headers.get('x-duitku-signature')).toBe(await hmac(CODE + request.headers.get('x-duitku-timestamp')))
    expect(request.body).toMatchObject({ merchantOrderId: id, paymentAmount: 60_000, email: 'budi@example.com', callbackUrl: 'http://example.com/api/webhook/duitku',
      returnUrl: `http://example.com/pesanan/${o.number}?s=${o.secret}&bayar=1` })
    expect(request.body.expiryPeriod as number).toBeLessThanOrEqual(1440)
    expect(await (await online(o)).json()).toEqual({ url: PAGE })
    expect(sent).toHaveLength(1)
    // Only for whoever holds the order's link.
    expect((await online({ ...o, secret: 'f'.repeat(24) })).status).toBe(404)
    // The order page offers the payment.
    expect(await (await call(`/pesanan/${o.number}?s=${o.secret}`)).text()).toContain('Bayar Sekarang')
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

  it('marks the order paid once on a callback that Duitku confirms, and sends one email (TC-13, TC-14)', async () => {
    const { o, id } = await started()
    status = { statusCode: '00', amount: '60000' }
    expect(await (await callback(id)).text()).toBe('OK')
    expect((await callback(id)).status).toBe(200)
    // The alarm finds nothing more to do either.
    await inMain((sql) => sql.exec('UPDATE kios_online_payments SET check_at = 1'))
    await runAlarm()
    expect(await inMain((sql) => sql.exec<{ n: number }>('SELECT sold_count AS n FROM kios_products WHERE id = ?', product.id).one().n)).toBe(1)
    const paid = await detail(o)
    expect(paid).toMatchObject({ status: 'paid', method: 'online' })
    expect(paid.events.filter((e) => e.type === 'paid')).toHaveLength(1)
    expect((await outbox()).filter((m) => m.to_address === 'budi@example.com' && m.subject.includes('siap diakses'))).toHaveLength(1)
    expect((await outbox()).filter((m) => m.to_address === 'kreator@kios.test' && m.subject.includes('lunas'))).toHaveLength(1)
    expect(await stock()).toBe(4)
    expect((await online(o)).status).toBe(409)
  })

  it('takes the older MD5 signature, and refuses a wrong one without asking Duitku or changing anything (TC-13)', async () => {
    const { o, id } = await started()
    sent = []; status = { statusCode: '00', amount: '60000' }
    expect((await callback(id, 60_000, { signature: await hmac(`${CODE}60000${id}`, 'other key') })).status).toBe(400)
    expect((await callback(id, 60_000, { signature: '' })).status).toBe(400)
    expect((await callback(id, 60_000, { merchantCode: 'DS1' })).status).toBe(400)
    expect(sent).toHaveLength(0)
    expect((await detail(o)).status).toBe('pending')
    expect((await callback('unknown-1')).status).toBe(404)
    expect((await callback(id, 60_000, { signature: await md5(`${CODE}60000${id}${KEY}`) })).status).toBe(200)
    expect((await detail(o)).status).toBe('paid')
  })

  it('believes Duitku, not the callback: unpaid stays unpaid, and no answer asks for another callback (TC-13)', async () => {
    const { o, id } = await started()
    expect((await callback(id)).status).toBe(200)
    expect((await detail(o)).status).toBe('pending')
    status = 'down'
    expect((await callback(id)).status).toBe(503)
    expect((await detail(o)).status).toBe('pending')
  })

  it('settles when the buyer comes back, also without a callback', async () => {
    const { o } = await started()
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: false })
    status = { statusCode: '00', amount: '60000' }
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: true })
    expect((await detail(o)).status).toBe('paid')
  })

  it('finds a lost payment from the alarm, also when the order expired and its stock was sold since (TC-14)', async () => {
    await inMain((sql) => sql.exec('UPDATE kios_products SET stock = 1 WHERE id = ?', product.id))
    const { o } = await started()
    await inMain((sql) => { sql.exec('UPDATE kios_orders SET expires_at = 1'); sql.exec('UPDATE kios_online_payments SET check_at = 1, expires_at = 1') })
    status = 'down'
    await runAlarm()
    expect((await detail(o)).status).toBe('expired')
    expect((await payments())[0]!.status).toBe('pending')
    // The released unit is sold to someone else meanwhile.
    const other = await checkout({ email: 'sari@example.com' })
    expect(other.status).toBe(201)
    expect(await stock()).toBe(0)
    await inMain((sql) => sql.exec('UPDATE kios_online_payments SET check_at = 1'))
    status = { statusCode: '00', amount: '60000' }
    await runAlarm()
    const paid = await detail(o)
    expect(paid).toMatchObject({ status: 'paid', stockShort: 1 })
    expect(await stock()).toBe(0)
  })

  it('gives up on a transaction nobody paid', async () => {
    await started()
    await inMain((sql) => sql.exec('UPDATE kios_online_payments SET check_at = 1, expires_at = 1'))
    await runAlarm()
    expect((await payments())[0]!.status).toBe('expired')
    expect(await inMain((sql) => sql.exec('SELECT 1 FROM kios_online_payments WHERE check_at IS NOT NULL').toArray())).toEqual([])
  })

  it('keeps asking while Duitku does not answer, up to hourly, notes it, and still finds the payment later', async () => {
    const { o } = await started()
    status = 'down'
    for (let i = 0; i < 8; i++) {
      await inMain((sql) => sql.exec('UPDATE kios_online_payments SET check_at = 1'))
      await runAlarm()
    }
    expect((await payments())[0]!.status).toBe('pending')
    const next = await inMain((sql) => sql.exec<{ check_at: number }>('SELECT check_at FROM kios_online_payments').one().check_at)
    expect(next - Date.now()).toBeLessThanOrEqual(60 * 60_000)
    expect((await detail(o)).events.filter((e) => e.type === 'online_unchecked')).toHaveLength(1)
    status = { statusCode: '00', amount: '60000' }
    expect(await (await online(o, { check: true })).json()).toEqual({ settled: true })
    expect((await detail(o)).status).toBe('paid')
  })

  it('never drops money that does not fit: wrong amount, cancelled order, second payment', async () => {
    const a = await started()
    status = { statusCode: '00', amount: '50000' }
    await callback(a.id, 50_000)
    const wrong = await detail(a.o)
    expect(wrong.status).toBe('pending')
    expect(wrong.events.some((e) => e.type === 'online_mismatch')).toBe(true)

    const b = await order()
    await online(b)
    const bId = (await payments()).at(-1)!.merchant_order_id
    expect((await call(`/api/admin/kios/pesanan/${b.number}/aksi`, { method: 'POST', cookie: admin, body: { action: 'cancel' } })).status).toBe(200)
    status = { statusCode: '00', amount: '60000' }
    await callback(bId)
    const late = await detail(b)
    expect(late.status).toBe('cancelled')
    expect(late.events.some((e) => e.type === 'online_late')).toBe(true)
  })

  it('tests the stored credentials, and never shows the key', async () => {
    const view = await (await call('/api/admin/kios/pembayaran', { cookie: admin })).json<PaymentSettingsView>()
    expect(view.duitku).toEqual({ online: true, merchantCode: CODE, mode: 'sandbox', keySaved: true, ready: true })
    expect(JSON.stringify(view)).not.toContain(KEY)
    const r = await (await call('/api/admin/kios/pembayaran/tes', { method: 'POST', cookie: admin })).json<{ ok: boolean; message: string }>()
    expect(r).toEqual({ ok: true, message: 'Terhubung ke Duitku sandbox. Metode aktif: QRIS, BCA VA.' })
    expect(sent[0]!.url).toBe('https://sandbox.duitku.com/webapi/api/merchant/paymentmethod/getpaymentmethod')
  })
})
