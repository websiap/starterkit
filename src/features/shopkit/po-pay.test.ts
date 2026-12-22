import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings } from './contract'
import type { Customer, ResellerGroup } from './customer'
import { applyTransaction } from './online'
import type { AdminOrder, CheckoutPreview, OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import type { PoInput, PoListView, PoPeriod } from './po'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
const DAY = 86_400_000
let admin = '', cookie = '', code = '', store: Awaited<ReturnType<typeof readyStore>>
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const send = (path: string, method = 'GET', body?: unknown) => call(`${API}/${path}`, { method, cookie: admin, ...(body === undefined ? {} : { body }) })
const main = () => env.DB.get(env.DB.idFromName('main'))
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(main(), (_i, state) => fn(state.storage.sql))
const errorsOf = async (response: Response) => { expect(response.status).toBe(422); return (await response.json<{ errors: Record<string, string> }>()).errors }
const act = (body: unknown) => send(`po/${code}/action`, 'POST', body)
const openPayment = (payUntil = dayOf(Date.now() + 10 * DAY)) => act({ action: 'pay', payUntil })
const list = () => inMain((sql) => sql.exec<{ hash: string }>("SELECT hash FROM shopkit_customer_sessions LIMIT 1").one().hash)
  .then((hash) => (main() as unknown as { shopkitMyPoList(hash: string, code: string): Promise<PoListView> }).shopkitMyPoList(hash, code))
const lines = (qty: number) => [{ code: store.product.code, combo: [], qty }]
/** 40.000 is the group's price from 50 pieces: the whole commitment decides it, not one order's quantity. */
const pay = (qty: number, extra: Record<string, unknown> = {}, as: string | undefined = cookie) => call('/api/shopkit/checkout', { method: 'POST', cookie: as, body: {
  ...BUYER, email: 'budi@example.com', lines: lines(qty), shipping: `courier:${store.courier.id}`, payment: 'transfer', expectedTotal: 40_000 * qty + 10_000, po: code, ...extra } })
const paid = async (qty: number, extra?: Record<string, unknown>) => { const r = await pay(qty, extra); expect([r.status, r.ok ? '' : await r.clone().text()]).toEqual([201, '']); return r.json<OrderCreated>() }
const order = async (number: string) => (await send(`orders/${number}`)).json<AdminOrder>()
const payment = (number: string, body: unknown) => send(`orders/${number}/payment`, 'POST', body)
const stock = () => inMain((sql) => [sql.exec<{ stock: number }>('SELECT stock FROM shopkit_stock_rules').one().stock, sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_stock_history WHERE ref <> ''").one().n])
const expire = (number: string) => inMain((sql) => { sql.exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - 1000, number) }).then(() => runDurableObjectAlarm(main()))

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  const gold = (await (await send('resellers', 'POST', { name: 'Gold', notes: '' })).json<ResellerGroup>()).id
  store = await readyStore(admin, 7, { wholesale: true, resellerRules: [{ groupId: gold, opts: [], minQty: 1, price: 45_000 }, { groupId: gold, opts: [], minQty: 50, price: 40_000 }] })
  await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), poList: true })
  const customer = await (await send('customers', 'POST', { firstName: 'Budi', lastName: '', email: 'budi@example.com', phone: '', newsletter: false, type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: gold })).json<Customer>()
  await send(`customers/${customer.code}/password`, 'PUT', { password: 'Agen-Rahasia-1' })
  cookie = ((await call('/api/shopkit/account/login', { method: 'POST', body: { email: 'budi@example.com', password: 'Agen-Rahasia-1' } })).headers.get('Set-Cookie') ?? '').split(';')[0]!
  const input: PoInput = { name: 'Seri Kisah Nabi', visibility: 'groups', groupIds: [gold], opensAt: Date.now() - DAY, closesAt: Date.now() + DAY, payFrom: dayOf(Date.now() + 30 * DAY), payUntil: dayOf(Date.now() + 40 * DAY),
    readyOn: null, reducePercent: 20, graceDays: 5, items: [{ productId: store.product.id, quota: null, maxPerPartner: null }] }
  code = (await (await send('po', 'POST', input)).json<PoPeriod>()).code
  await act({ action: 'publish' })
  expect((await call(`/api/shopkit/po/${code}/fill`, { method: 'POST', cookie, body: { lines: [{ code: store.product.code, combo: [], from: 0, qty: 50 }] } })).status).toBe(200)
})
const close = () => inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET closes_at = ?', Date.now() - 1000) })

describe('opening payment', () => {
  it('waits for the list to close, needs a deadline from today on, and the deadline may move', async () => {
    expect((await openPayment()).status).toBe(409)
    await close()
    expect((await pay(1)).status).toBe(409)
    expect(Object.keys(await errorsOf(await openPayment(dayOf(Date.now() - 2 * DAY))))).toEqual(['payUntil'])
    expect(Object.keys(await errorsOf(await openPayment('2027-02-30')))).toEqual(['payUntil'])
    expect(await (await openPayment()).json()).toMatchObject({ status: 'payment', payUntil: dayOf(Date.now() + 10 * DAY) })
    // Written down now, before the alarm came.
    expect(await inMain((sql) => sql.exec('SELECT est_subtotal FROM shopkit_po_members').one())).toEqual({ est_subtotal: 2_000_000 })
    expect(await (await openPayment(dayOf(Date.now() + 20 * DAY))).json()).toMatchObject({ payUntil: dayOf(Date.now() + 20 * DAY) })
    expect((await act({ action: 'cancel', reason: 'Tidak jadi' })).status).toBe(409)
  })

  it('closes checkout after the deadline', async () => {
    await close(); await openPayment()
    expect((await call(`/akun/po/${code}/bayar`, { cookie })).status).toBe(200)
    await inMain((sql) => { sql.exec('UPDATE shopkit_po_periods SET pay_until = ?', dayOf(Date.now() - 2 * DAY)) })
    expect((await pay(1)).status).toBe(409)
    expect(await list()).toMatchObject({ canPay: false })
    expect((await call(`/akun/po/${code}/bayar`, { cookie, redirect: 'manual' } as Parameters<typeof call>[1])).status).toBe(302)
  })
})

describe('checkout from the list', () => {
  beforeEach(async () => { await close(); await openPayment() })

  it('pays 50 in two orders to two addresses, never more, at the price of the whole commitment, without touching the stock', async () => {
    const before = await stock()
    const preview = await (await call('/api/shopkit/checkout/preview', { method: 'POST', cookie, body: { lines: lines(30), district: BUYER.district, po: code } })).json<CheckoutPreview>()
    expect(preview).toMatchObject({ cart: { subtotal: 1_200_000, ready: true }, payments: { cod: false } })
    const first = await paid(30)
    expect(await list()).toMatchObject({ entries: [{ qty: 50, ordered: 30, paid: 0 }], orders: [{ number: first.number, qty: 30, status: 'unpaid' }] })
    expect((await pay(21)).status).toBe(409)
    const second = await paid(20, { address: 'Jl. Melati 9' })
    expect((await pay(1)).status).toBe(409)
    expect((await payment(first.number, { action: 'paid' })).status).toBe(200)
    expect((await send(`orders/${first.number}/shipping`, 'POST', { action: 'ship', courier: 'JNE', resi: 'X1', items: null })).status).toBe(200)
    expect(await list()).toMatchObject({ entries: [{ ordered: 50, paid: 30 }] })
    expect(await order(second.number)).toMatchObject({ po: { code, name: 'Seri Kisah Nabi' }, address: { line: 'Jl. Melati 9' }, items: [{ price: 40_000, qty: 20 }] })
    expect(await stock()).toEqual(before)
  })

  it('two orders at once cannot both take the rest', async () => {
    expect((await Promise.all([pay(50), pay(50)])).map((r) => r.status).sort()).toEqual([201, 409])
  })

  it('gives the quantity of a cancelled, rejected, or expired order back; a refunded one keeps it', async () => {
    const before = await stock()
    const { number, secret } = await paid(50)
    expect((await call(`/api/shopkit/invoice/${number}/cancel`, { method: 'POST', body: { secret } })).status).toBe(200)
    expect(await list()).toMatchObject({ entries: [{ ordered: 0 }] })
    const refused = await paid(50)
    expect((await payment(refused.number, { action: 'reject', reason: 'Salah alamat' })).status).toBe(200)
    expect(await list()).toMatchObject({ entries: [{ ordered: 0 }] })
    const late = await paid(50)
    await expire(late.number)
    expect((await order(late.number)).paymentStatus).toBe('expired')
    const next = await paid(50)
    // The expired one cannot come back: its quantity is taken.
    expect((await payment(late.number, { action: 'paid' })).status).toBe(409)
    await payment(next.number, { action: 'paid' })
    expect((await payment(next.number, { action: 'refund', mode: 'total', reason: 'Barang cacat', amount: null })).status).toBe(200)
    expect((await pay(1)).status).toBe(409)
    expect(await stock()).toEqual(before)
  })

  it('an expired order paid online after its quantity was taken asks for a refund', async () => {
    const late = await paid(50)
    await expire(late.number)
    await paid(50)
    await runInDurableObject(main(), (_i, state) => {
      const sql = state.storage.sql
      const o = sql.exec<{ id: number; total: number; unique_code: number }>('SELECT id, total, unique_code FROM shopkit_orders WHERE number = ?', late.number).one()
      const { id } = sql.exec<{ id: number }>(`INSERT INTO shopkit_online_payments (order_id, merchant_order_id, reference, payment_url, amount, status, created_at, expires_at) VALUES (?, 'M1', 'R1', '', ?, 'pending', 1, 2) RETURNING id`, o.id, o.total - o.unique_code).one()
      applyTransaction(state.storage, id, { ok: true, state: 'paid', amount: o.total - o.unique_code, reference: 'R1' })
    })
    expect((await order(late.number)).paymentStatus).toBe('refund_requested')
    expect(await list()).toMatchObject({ entries: [{ ordered: 50, paid: 0 }] })
  })

  it('is for the partner alone, only what is on the list, and never Bayar di Tempat', async () => {
    expect((await pay(1, {}, '')).status).toBe(409)
    expect((await pay(1, { lines: [{ code: 'P-XXXXX', combo: [], qty: 1 }] })).status).toBe(409)
    expect((await pay(1, { lines: [...lines(1), ...lines(1)] })).status).toBe(409)
    expect((await pay(1, { po: 'PO-XXXXX' })).status).toBe(409)
    expect(Object.keys(await errorsOf(await pay(1, { payment: 'cod' })))).toEqual(['payment'])
  })

  it('staff may change the address and price of its order, not its quantity', async () => {
    const { number } = await paid(10)
    const edit = (item: object) => send(`orders/${number}`, 'PUT', { items: [item], name: 'Budi', phone: BUYER.phone, email: 'budi@example.com', pickup: false, district: BUYER.district, address: 'Jl. Baru 7',
      postalCode: BUYER.postalCode, dropshipper: null, shippingName: 'Kurir Kota', shippingEstimate: '', shippingCost: 10_000 })
    expect(Object.keys(await errorsOf(await edit({ position: 0, qty: 60, price: 40_000 })))).toEqual(['items'])
    expect((await edit({ position: 0, qty: 10, price: 39_000 })).status).toBe(200)
    expect(await list()).toMatchObject({ entries: [{ ordered: 10 }] })
    expect((await payment(number, { action: 'method', method: 'cod' })).status).toBe(409)
  })
})
