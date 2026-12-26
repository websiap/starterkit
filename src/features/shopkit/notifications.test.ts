import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { EmailTemplateView } from './email-templates'
import { scheduleAlarm } from './expiry'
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
    expect(shipped!.text_body).toContain('Nomor resi: JNE0012345\nhttps://www.jne.co.id/tracking-package\n')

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

describe('scheduled emails (alarm)', () => {
  const main = () => env.DB.get(env.DB.idFromName('main'))
  const set = (o: OrderCreated, sql: string, ...values: (number | null)[]) => inMain((db) => { db.exec(`UPDATE shopkit_orders SET ${sql} WHERE number = ?`, ...values, o.number) })
  const alarm = async () => {
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    expect(await runDurableObjectAlarm(main())).toBe(true)
  }
  const refs = async () => (await outbox()).map((m) => m.ref.split(':').at(-1))

  it('sends Order Akan Expired once before the payment deadline', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await mailOn()
    await clearOutbox()
    await set(placed, 'created_at = ?, expires_at = ?', Date.now() - 10 * 86_400_000, Date.now() + 3_600_000) // warning (7 days before) is due
    await alarm()
    expect(await refs()).toEqual(['order_expiring'])
    expect((await outbox())[0]!.text_body).toContain(`${ORIGIN}/invoice/${placed.number}`)
    await alarm()
    expect(await refs()).toEqual(['order_expiring'])
  })

  it('skips a warning that would come with the invoice, and orders from before origins were kept', async () => {
    const { order } = await readyStore(admin)
    const fresh = await order(1)
    const old = await order(1, '203.0.113.51')
    await mailOn()
    await clearOutbox()
    await set(fresh, 'expires_at = ?', Date.now() + 3_600_000) // made an hour ago in effect: the warning would be due at once
    await set(old, 'origin = NULL, created_at = ?, expires_at = ?', Date.now() - 10 * 86_400_000, Date.now() + 3_600_000)
    await alarm()
    expect(await outbox()).toEqual([])
    const handled = await inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM shopkit_orders WHERE expiry_warned_at IS NOT NULL').one().n)
    expect(handled).toBe(2)
  })

  it('sends Peringatan Belum Dibayar once, after Kirim Pengingat, only while unpaid', async () => {
    const { order } = await readyStore(admin)
    const unpaid = await order(1)
    const paid = await order(1, '203.0.113.51')
    await call(`/api/admin/shopkit/orders/${paid.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid', sendEmail: false } })
    await inMain((sql) => putSetting(sql, 'shopkit.unpaidReminder', '60', null))
    await mailOn()
    await clearOutbox()
    await set(unpaid, 'created_at = ?', Date.now() - 2 * 3_600_000)
    await set(paid, 'created_at = ?', Date.now() - 2 * 3_600_000)
    await alarm()
    expect((await outbox()).map((m) => m.ref)).toEqual([`shopkit:order:${unpaid.number}:order_unpaid`])
    await alarm()
    expect(await refs()).toEqual(['order_unpaid'])
  })

  it('wakes for the next reminder or mail retry, not only for expiry', async () => {
    const { order } = await readyStore(admin)
    const placed = await order(1)
    const expires = await inMain((sql) => sql.exec<{ e: number; c: number }>('SELECT expires_at AS e, created_at AS c FROM shopkit_orders WHERE number = ?', placed.number).one())
    const at = () => runInDurableObject(main(), async (_, state) => { await scheduleAlarm(state.storage); return state.storage.getAlarm() })
    expect(await at()).toBe(expires.e - 7 * 86_400_000) // Peringatan Expired: 7 days before
    await inMain((sql) => putSetting(sql, 'shopkit.unpaidReminder', '60', null))
    expect(await at()).toBe(expires.c + 3_600_000)
    await mailOn()
    const retry = Date.now() + 120_000
    await inMain((sql) => { sql.exec(`INSERT INTO mail_outbox (to_address, subject, text_body, status, attempts, next_attempt_at, created_at) VALUES ('a@b.id', 's', 't', 'pending', 1, ?, ?)`, retry, Date.now()) })
    expect(await at()).toBe(retry)
  })
})

describe('Riwayat Email', () => {
  it('lists sent mail with its kind and status, filters, searches, and opens one', async () => {
    await mailOn()
    const { order } = await readyStore(admin)
    const placed = await order(1)
    await inMain((sql) => { sql.exec("UPDATE mail_outbox SET status = 'failed', last_error = 'SMTP 550', attempts = 6 WHERE to_address = 'owner@toko.id'") })
    type Row = { id: number; to: string; subject: string; status: string; kind: string; order: string | null; template: string | null; attempts: number }
    const list = await (await call('/api/admin/shopkit/email-log', { cookie: admin })).json<{ total: number; items: Row[] }>()
    expect(list.total).toBe(2)
    expect(list.items.map((m) => [m.to, m.kind, m.template, m.order])).toEqual([
      ['owner@toko.id', 'staff', 'Order Baru', placed.number],
      ['budi@example.com', 'buyer', 'Invoice', placed.number],
    ])
    const failed = await (await call('/api/admin/shopkit/email-log?status=failed', { cookie: admin })).json<{ items: Row[] }>()
    expect(failed.items.map((m) => m.to)).toEqual(['owner@toko.id'])
    const found = await (await call('/api/admin/shopkit/email-log?q=budi%40example', { cookie: admin })).json<{ items: Row[] }>()
    expect(found.items.map((m) => m.to)).toEqual(['budi@example.com'])
    const one = await (await call(`/api/admin/shopkit/email-log/${failed.items[0]!.id}`, { cookie: admin })).json<Row & { text: string; lastError: string }>()
    expect(one).toMatchObject({ status: 'failed', lastError: 'SMTP 550', attempts: 6 })
    expect(one.text).toContain(placed.number)
    expect((await call('/api/admin/shopkit/email-log/999999', { cookie: admin })).status).toBe(404)
    expect((await call('/api/admin/shopkit/email-log')).status).toBe(401)
  })
})
