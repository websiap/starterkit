import { env, runInDurableObject } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { EmailTemplateView } from './email-templates'
import type { OrderCreated } from './order'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
type Mail = { to_address: string; subject: string; text_body: string; ref: string }
const outbox = () => inMain((sql) => sql.exec<Mail>('SELECT to_address, subject, text_body, ref FROM mail_outbox ORDER BY id').toArray())
const clearOutbox = () => inMain((sql) => { sql.exec('DELETE FROM mail_outbox') })
const mailOn = () => inMain((sql) => {
  for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
  sql.exec("UPDATE users SET profile_email = 'owner@toko.id'")
})
const API = '/api/admin/shopkit/email-templates'
const payment = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/payment`, { method: 'POST', cookie: admin, body })
const shipping = (o: OrderCreated, body: Record<string, unknown>) => call(`/api/admin/shopkit/orders/${o.number}/shipping`, { method: 'POST', cookie: admin, body })

describe('order emails', () => {
  it('checkout mails the Invoice to the buyer and Order Baru to staff, filled from the templates', async () => {
    await mailOn()
    const { order } = await readyStore(admin)
    const placed = await order(1)
    const mail = await outbox()
    expect(mail.map((m) => [m.to_address, m.ref])).toEqual([
      ['budi@example.com', `shopkit:order:${placed.number}:order_invoice`],
      ['owner@toko.id', `shopkit:order:${placed.number}:staff_new_order`],
    ])
    expect(mail[0]!.subject).toContain(placed.number)
    expect(mail[0]!.text_body).toContain('Budi')
    expect(mail[0]!.text_body).toContain(`${ORIGIN}/invoice/${placed.number}?s=${placed.secret}`)
    expect(mail[0]!.text_body).toContain('1 x Kaos')
    expect(mail[0]!.text_body).not.toMatch(/\{\{/)
  })

  it('sends nothing while mail is off or the template is turned off', async () => {
    const { order } = await readyStore(admin)
    await order(1)
    expect(await outbox()).toEqual([])
    await mailOn()
    const off = await call(`${API}/staff_new_order`, { method: 'PUT', cookie: admin, body: { subject: 'Order baru {{ order_id }}', body: 'Ada order.', enabled: false } })
    expect(off.status).toBe(200)
    await order(1, '203.0.113.51')
    expect((await outbox()).map((m) => m.ref.split(':').at(-1))).toEqual(['order_invoice'])
  })

  it('staff actions mail the buyer unless Kirim Email is unticked', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await mailOn()
    expect((await payment(placed, { action: 'paid', sendEmail: false })).status).toBe(200)
    expect(await outbox()).toEqual([])
    await payment(placed, { action: 'reject', reason: 'x' }) // a paid order cannot be rejected: no mail either
    expect(await outbox()).toEqual([])
    expect((await shipping(placed, { action: 'ship', courier: 'JNE REG', resi: 'JNE0012345', items: null })).status).toBe(200)
    const [shipped] = await outbox()
    expect(shipped).toMatchObject({ to_address: 'budi@example.com', ref: `shopkit:order:${placed.number}:order_shipped` })
    expect(shipped!.text_body).toContain('JNE0012345')

    const other = await order(1, '203.0.113.52')
    await clearOutbox()
    await payment(other, { action: 'paid' })
    expect((await outbox()).map((m) => m.ref.split(':').at(-1))).toEqual(['order_paid'])
    const third = await order(1, '203.0.113.53')
    await clearOutbox()
    await payment(third, { action: 'reject', reason: 'Stok habis' })
    expect((await outbox()).map((m) => m.ref.split(':').at(-1))).toEqual(['order_rejected'])
  })

  it('a buyer payment report mails Konfirmasi Pembayaran to staff', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await mailOn()
    const accountId = String((await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<{ accounts: { id: number }[] }>()).accounts[0]!.id)
    const total = (await (await call(`/api/shopkit/invoice/${placed.number}?s=${placed.secret}`)).json<{ total: number }>()).total
    const form = new FormData()
    for (const [key, value] of Object.entries({ secret: placed.secret, transferDate: '2026-12-13', accountId, fromBank: 'BRI', fromName: 'Budi S', amount: String(total) })) form.append(key, value)
    const response = await exports.default.fetch(new Request(`${ORIGIN}/api/shopkit/invoice/${placed.number}/payment`, { method: 'POST', headers: { Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.60' }, body: form }))
    expect(response.status).toBe(200)
    const [mail] = await outbox()
    expect(mail).toMatchObject({ to_address: 'owner@toko.id', ref: `shopkit:order:${placed.number}:staff_payment_report` })
  })
})

describe('customer emails', () => {
  it('signup mails Selamat Sudah Mendaftar; Lupa Password uses its template', async () => {
    await mailOn()
    await call('/api/shopkit/account/signup', { method: 'POST', ip: '203.0.113.5', body: { name: 'Rina Wati', email: 'rina@example.com', password: 'Rahasia-Toko-123', newsletter: false } })
    await call(`${API}/customer_reset`, { method: 'PUT', cookie: admin, body: { subject: 'Reset untuk {{ customer_name }}', body: 'Klik {{ reset_password_link }}', enabled: true } })
    await call('/api/shopkit/account/forgot', { method: 'POST', body: { email: 'rina@example.com' } })
    const mail = await outbox()
    expect(mail.map((m) => m.ref.replace(/:\d+$/, ''))).toEqual(['shopkit:customer:customer_welcome', 'shopkit:customer:customer_reset'])
    expect(mail[1]!.subject).toBe('Reset untuk Rina Wati')
    expect(mail[1]!.text_body).toMatch(new RegExp(`^Klik ${ORIGIN}/akun/reset\\?token=[0-9a-f]+$`))
  })
})

describe('email templates admin', () => {
  it('lists the defaults, saves, restores the default, and sends a test email', async () => {
    const list = await (await call(API, { cookie: admin })).json<{ templates: EmailTemplateView[]; mailEnabled: boolean; staffEmails: string[] }>()
    expect(list.mailEnabled).toBe(false)
    expect(list.templates.map((t) => t.key)).toContain('order_invoice')
    const invoice = list.templates.find((t) => t.key === 'order_invoice')!
    expect(invoice).toMatchObject({ group: 'Order', label: 'Invoice', custom: false, enabled: true })

    expect((await call(`${API}/order_invoice`, { method: 'PUT', cookie: admin, body: { subject: '', body: 'x', enabled: true } })).status).toBe(422)
    expect((await call(`${API}/nope`, { method: 'PUT', cookie: admin, body: { subject: 'a', body: 'b', enabled: true } })).status).toBe(404)
    await call(`${API}/order_invoice`, { method: 'PUT', cookie: admin, body: { subject: 'Pesanan {{order_id}}', body: 'Halo', enabled: true } })
    const saved = (await (await call(API, { cookie: admin })).json<{ templates: EmailTemplateView[] }>()).templates.find((t) => t.key === 'order_invoice')!
    expect(saved).toMatchObject({ subject: 'Pesanan {{order_id}}', body: 'Halo', custom: true })
    expect((await call(`${API}/order_invoice`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await (await call(API, { cookie: admin })).json<{ templates: EmailTemplateView[] }>()).templates.find((t) => t.key === 'order_invoice')).toEqual(invoice)

    expect((await call(`${API}/order_invoice/test`, { method: 'POST', cookie: admin, body: { to: 'qa@toko.id' } })).status).toBe(503)
    await mailOn()
    expect((await call(`${API}/order_invoice/test`, { method: 'POST', cookie: admin, body: { to: 'bukan email' } })).status).toBe(422)
    expect((await call(`${API}/order_invoice/test`, { method: 'POST', cookie: admin, body: { to: 'qa@toko.id' } })).status).toBe(200)
    const [test] = await outbox()
    expect(test).toMatchObject({ to_address: 'qa@toko.id', ref: 'shopkit:test:order_invoice' })
    expect(test!.subject).toMatch(/^\[Tes\] /)
    expect(test!.text_body).not.toMatch(/\{\{ ?(customer_name|order_id) ?\}\}/)
  })
})
