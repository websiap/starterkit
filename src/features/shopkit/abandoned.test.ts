import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { AbandonedCheckout } from './abandoned-cart'
import { sendReminders } from './expiry'
import type { OrderCreated } from './order'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/abandoned'
const main = () => env.DB.get(env.DB.idFromName('main'))
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(main(), (_i, state) => fn(state.storage.sql))
const outbox = () => inMain((sql) => sql.exec<{ to_address: string; ref: string; text_body: string }>('SELECT to_address, ref, text_body FROM mail_outbox ORDER BY id').toArray())
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
})
const record = (body: Record<string, unknown>, ip = '203.0.113.70') => call('/api/shopkit/checkout/abandoned', { method: 'POST', ip, body })
const list = async () => (await call(API, { cookie: admin })).json<{ items: AbandonedCheckout[]; reminder: string }>()

describe('checkout tertinggal', () => {
  it('records a started checkout by token, lists it for staff, and drops it when the buyer orders', async () => {
    const { product, courier } = await readyStore(admin, 10)
    const lines = [{ code: product.code, combo: [], qty: 2 }]
    expect((await record({ email: '', phone: '', lines })).status).toBe(422)
    expect((await record({ email: 'budi@example.com', lines: [] })).status).toBe(400)
    const { token } = await (await record({ email: 'Budi@Example.com', name: 'Budi', phone: '0812 3456 7890', lines })).json<{ token: string }>()
    expect(token).toMatch(/^[0-9a-f]{32}$/)
    // The same browser updates its record.
    expect(await (await record({ token, email: 'budi@example.com', name: 'Budi', phone: '0812 3456 7890', lines: [{ ...lines[0], qty: 3 }] })).json()).toEqual({ token })
    const shown = await list()
    expect(shown.reminder).toBe('180')
    expect(shown.items).toEqual([expect.objectContaining({ email: 'budi@example.com', name: 'Budi', subtotal: 150_000,
      items: [{ name: product.name, variant: '', qty: 3 }], remindedAt: null, recoverUrl: `/checkout/pulihkan/${token}` })])

    // The recovery page carries the cart; an unknown token is a 404.
    const page = await (await call(`/checkout/pulihkan/${token}`)).text()
    expect(page).toContain('"recover"')
    expect(page).toContain(product.code)
    expect((await call(`/checkout/pulihkan/${'0'.repeat(32)}`)).status).toBe(404)
    expect((await call(API)).status).toBe(401)

    const placed = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.71', body: {
      ...BUYER, lines, shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 110_000, abandoned: token } })
    expect(placed.status).toBe(201)
    expect((await list()).items).toEqual([])
    expect((await call(`/checkout/pulihkan/${token}`)).status).toBe(404)
  })

  it('sends one reminder after the delay to records with an email; staff can change the delay or delete', async () => {
    const { product } = await readyStore(admin, 10)
    await mailOn()
    const lines = [{ code: product.code, combo: [], qty: 1 }]
    await record({ email: 'siti@example.com', name: 'Siti', phone: '', lines })
    await record({ email: '', name: 'Tanpa Email', phone: '0813 1111 2222', lines }, '203.0.113.72')
    const remind = (later: number) => runInDurableObject(main(), (_i, state) => sendReminders(state.storage, Date.now() + later))

    await remind(60 * 60_000)
    expect((await outbox()).filter((m) => m.ref.includes('cart_abandoned'))).toEqual([])
    await remind(4 * 60 * 60_000)
    await remind(5 * 60 * 60_000)
    const sent = (await outbox()).filter((m) => m.ref.includes('cart_abandoned'))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to_address).toBe('siti@example.com')
    expect(sent[0]!.text_body).toContain(`1 × ${product.name}`)
    expect(sent[0]!.text_body).toMatch(/\/checkout\/pulihkan\/[0-9a-f]{32}/)
    const items = (await list()).items
    expect(items.find((a) => a.email === 'siti@example.com')!.remindedAt).toEqual(expect.any(Number))

    expect((await call(API, { method: 'PUT', cookie: admin, body: { reminder: '5' } })).status).toBe(400)
    expect((await call(API, { method: 'PUT', cookie: admin, body: { reminder: 'never' } })).status).toBe(200)
    expect((await list()).reminder).toBe('never')
    expect((await call(`${API}/${items[0]!.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await list()).items).toHaveLength(1)
  })

  it('is gone after 30 days by itself, with email off and reminders off, as checkout tells the buyer', async () => {
    const { product } = await readyStore(admin, 10)
    await call(API, { method: 'PUT', cookie: admin, body: { reminder: 'never' } })
    await record({ email: 'siti@example.com', name: 'Siti', phone: '', lines: [{ code: product.code, combo: [], qty: 1 }] })
    const kept = () => inMain((sql) => sql.exec<{ at: number }>('SELECT updated_at AS at FROM shopkit_abandoned_checkouts').toArray())
    const [{ at }] = await kept() as [{ at: number }]
    const gone = at + 30 * 86_400_000
    // The store's alarm is set for that moment: nobody has to open a page.
    expect(await runInDurableObject(main(), (_i, state) => state.storage.getAlarm())).toBe(gone)
    await runInDurableObject(main(), (_i, state) => sendReminders(state.storage, gone - 1))
    expect(await kept()).toHaveLength(1)
    await runInDurableObject(main(), (_i, state) => sendReminders(state.storage, gone))
    expect(await kept()).toEqual([])
    expect(await outbox()).toEqual([])
  })

  it('ordering with the same email clears a record made elsewhere', async () => {
    const { product, order } = await readyStore(admin, 10)
    await record({ email: 'budi@example.com', name: 'Budi', phone: '', lines: [{ code: product.code, combo: [], qty: 1 }] })
    const placed: OrderCreated = await order(1)
    expect(placed.number).toBeTruthy()
    expect((await list()).items).toEqual([])
  })
})
