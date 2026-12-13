import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Product } from './contract'
import type { AdminOrder, OrderCreated } from './order'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const main = () => env.DB.get(env.DB.idFromName('main'))
const sqlOf = (instance: unknown) => (instance as { ctx: DurableObjectState }).ctx.storage.sql
const alarmAt = () => runInDurableObject(main(), (_, state) => state.storage.getAlarm())
const stock = (o: OrderCreated, action: string) => call(`/api/admin/shopkit/orders/${o.number}/stock`, { method: 'POST', cookie: admin, body: { action } })
const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const expiresAt = (o: OrderCreated) => runInDurableObject(main(), (instance) =>
  sqlOf(instance).exec<{ expires_at: number | null }>('SELECT expires_at FROM shopkit_orders WHERE number = ?', o.number).one().expires_at)
const backdate = (o: OrderCreated) => runInDurableObject(main(), (instance) => {
  sqlOf(instance).exec('UPDATE shopkit_orders SET expires_at = ? WHERE number = ?', Date.now() - 1000, o.number)
})

describe('stock actions (staff)', () => {
  it('Kembalikan Stok and Kurangi Stok move the order’s items and record it', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(3)
    expect(await stockOf(store.product.code)).toBe(7)
    expect((await stock(placed, 'reduce')).status).toBe(409)
    expect((await stock(placed, 'restore')).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(10)
    expect((await detail(placed)).stockStatus).toBe('not_reduced')
    expect((await stock(placed, 'restore')).status).toBe(409)
    expect((await stock(placed, 'reduce')).status).toBe(200)
    expect(await stockOf(store.product.code)).toBe(7)
    expect((await detail(placed)).events.slice(-2).map((e) => e.type)).toEqual(['stock_restored', 'stock_reduced'])
    expect((await stock(placed, 'nonsense')).status).toBe(400)
  })

  it('does not take stock for an order that failed', async () => {
    const store = await readyStore(admin, 10)
    const placed = await store.order(2)
    expect((await call(`/api/shopkit/invoice/${placed.number}/cancel`, { method: 'POST', body: { secret: placed.secret } })).status).toBe(200)
    expect((await stock(placed, 'reduce')).status).toBe(409)
    expect(await stockOf(store.product.code)).toBe(10)
  })
})

describe('order expiry (alarm)', () => {
  // Only expiry here: Peringatan Expired would wake the alarm earlier (notifications.test.ts).
  beforeEach(() => runInDurableObject(main(), (instance) => { putSetting(sqlOf(instance), 'shopkit.expiryWarning', 'never', null) }))

  it('points the alarm at the next order to expire', async () => {
    const store = await readyStore(admin, 10)
    const first = await store.order(1)
    const due = await expiresAt(first)
    expect(due).toBeGreaterThan(Date.now())
    expect(await alarmAt()).toBe(due)
    await store.order(1)
    expect(await alarmAt()).toBe(due)
  })

  it('expires unpaid orders past their time, gives the stock back, and leaves reported ones to staff', async () => {
    const store = await readyStore(admin, 20)
    const late = await store.order(2)
    const reported = await store.order(3)
    const later = await store.order(1)
    const accounts = (await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<{ accounts: { id: number }[] }>()).accounts
    const form = new FormData()
    for (const [key, value] of Object.entries({ secret: reported.secret, transferDate: '2026-12-13', accountId: String(accounts[0]!.id), fromBank: 'BRI', fromName: 'Budi', amount: '1' })) form.append(key, value)
    expect((await exports.default.fetch(new Request(`${ORIGIN}/api/shopkit/invoice/${reported.number}/payment`, { method: 'POST', headers: { Origin: ORIGIN }, body: form }))).status).toBe(200)
    await backdate(late)
    await backdate(reported)
    expect(await stockOf(store.product.code)).toBe(14)

    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    expect(await runDurableObjectAlarm(main())).toBe(true)

    const expired = await detail(late)
    expect(expired).toMatchObject({ paymentStatus: 'expired', stockStatus: 'not_reduced' })
    expect(expired.events.at(-1)).toMatchObject({ type: 'expired', actor: null })
    expect((await detail(reported)).paymentStatus).toBe('confirmable')
    expect((await detail(later)).paymentStatus).toBe('unpaid')
    expect(await stockOf(store.product.code)).toBe(16)
    expect(await alarmAt()).toBe(await expiresAt(later))
  })
})
