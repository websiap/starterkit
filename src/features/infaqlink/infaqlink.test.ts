import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { saveDuitku, duitkuConfig, KEY_GRACE_MS } from '@/features/infaqlink/config'
import { md5 } from '@/features/infaqlink/crypto'
import { applyCallback, getTx } from '@/features/infaqlink/payments'
import type { Sql } from '@/features/infaqlink/sql'
import { PASSWORD, ORIGIN, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

const order = (id = '20261113000000TEST') => ({
  id, link_id: null, target_url: 'https://example.org/materi', amount: 10000, flow: 'qris', status: 'pending', reference: 'gateway-reference',
  payment_code: 'SP', qr_string: 'QR-data', created_at: Date.now() - 1000, expires_at: Date.now() + 60000, updated_at: Date.now(),
})

async function provider() {
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
    await saveDuitku(state.storage.sql as unknown as Sql, env, { merchantCode: 'TEST01', apiKey: '0123456789abcdef', mode: 'sandbox', paymentMethod: 'SP' })
  })
}

async function callback(id: string, amount: string, signature?: string) {
  const fields = new URLSearchParams({ merchantCode: 'TEST01', merchantOrderId: id, amount, resultCode: '00', signature: signature ?? await md5('TEST01' + amount + id + '0123456789abcdef') })
  // Real Duitku callbacks have no same-origin header and are form encoded.
  return exports.default.fetch(new Request(ORIGIN + '/api/webhook/duitku', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: fields.toString() }))
}

async function tx(id: string) {
  return runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => getTx(state.storage.sql as unknown as Sql, id))
}

describe('InfaqLink payment boundary', () => {
  it('never creates a fake gateway payment when credentials are absent', async () => {
    const response = await call('/api/create-payment', { method: 'POST', body: { amount: 10000, flow: 'qris', link: 'https://example.org' } })
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ success: false })
    expect(await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM transactions').one().n)).toBe(0)
  })

  it('expires due imported payments via the alarm and preserves the public status shape', async () => {
    const { cookie } = await bootstrapAdmin()
    const row = { ...order(), expires_at: Date.now() - 1 }
    expect((await call('/api/admin/import', { method: 'POST', cookie, body: { transactions: [row] } })).status).toBe(200)
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), instance => instance.alarm())
    const status = await (await call(`/api/payment-status/${row.id}`)).json()
    expect(status).toMatchObject({ id: row.id, amount: '10000', flow: 'qris', status: 'expired', qrString: '' })
    expect(await (await call('/api/payment-status/unknown')).json()).toEqual({ status: 'not_found' })
  })

  it('verifies signed form callbacks, amount matching, idempotency and late archived recovery', async () => {
    const { cookie } = await bootstrapAdmin()
    const row = { ...order(), status: 'expired', archived_at: Date.now() - 1000 }
    expect((await call('/api/admin/import', { method: 'POST', cookie, body: { transactions: [row] } })).status).toBe(200)
    await provider()
    expect((await callback(row.id, '10000', '0'.repeat(32))).status).toBe(400)
    expect((await callback(row.id, '9999')).status).toBe(400)
    expect((await tx(row.id))?.status).toBe('expired')
    expect((await callback(row.id, '10000')).status).toBe(200)
    const paid = await tx(row.id)
    expect(paid).toMatchObject({ status: 'paid', archived_at: null, qr_string: '' })
    expect((await callback(row.id, '10000')).status).toBe(200)
    expect((await tx(row.id))?.paid_at).toBe(paid?.paid_at)
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      const sql = state.storage.sql as unknown as Sql
      applyCallback(sql, { merchantOrderId: row.id, amount: '10000', resultCode: '02', raw: {} })
      expect(getTx(sql, row.id)?.status).toBe('paid')
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM payment_events WHERE raw LIKE '%signature%'").one().n).toBe(0)
    })
  })

  it('limits voucher use and excludes paid vouchers from real-money reporting', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/voucher', { method: 'POST', cookie, body: { code: 'TEST-VOUCHER', maxUses: 1 } })).status).toBe(200)
    const body = { amount: 10000, flow: 'voucher', voucherCode: 'test-voucher', link: 'https://example.org' }
    const first = await call('/api/create-payment', { method: 'POST', body })
    expect(first.status).toBe(200)
    const payment = await first.json<{ merchantOrderId: string }>()
    expect((await tx(payment.merchantOrderId))?.status).toBe('paid')
    expect((await call('/api/create-payment', { method: 'POST', body })).status).toBe(400)
    const dashboard = await (await call('/api/admin/dashboard', { cookie })).json<{ summary: { paidSum: number; paidCount: number; attempts: number } }>()
    expect(dashboard.summary).toMatchObject({ paidSum: 0, paidCount: 0, attempts: 0 })
    expect((await call(`/api/admin/transaksi/${payment.merchantOrderId}`, { method: 'POST', cookie, body: { action: 'cancel', reason: 'Uji internal selesai' } })).status).toBe(200)
    expect((await tx(payment.merchantOrderId))?.status).toBe('cancelled')
  })
})

describe('InfaqLink administration and import', () => {
  it('rejects members and forced-password-change accounts on every new management read', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'reader', password: PASSWORD, role: 'member' } })
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'reader', password: PASSWORD } }))
    for (const path of ['dashboard', 'transaksi', 'materi', 'voucher', 'laporan', 'pengaturan', 'audit']) {
      expect((await call(`/api/admin/${path}`)).status).toBe(401)
      expect((await call(`/api/admin/${path}`, { cookie: member })).status).toBe(403)
    }
    await call('/api/auth/password', { method: 'POST', cookie: member, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const permanent = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'reader', password: 'Permanent-member-123!' } }))
    for (const path of ['dashboard', 'transaksi', 'materi', 'voucher', 'laporan', 'pengaturan', 'audit']) expect((await call(`/api/admin/${path}`, { cookie: permanent })).status).toBe(403)
  })

  it('validates the whole batch and idempotently upserts links, transactions and events', async () => {
    const { cookie } = await bootstrapAdmin()
    const link = { id: 'LESSON', title: 'Materi pertama', url: 'https://example.org/materi', active: 1, created_at: Date.now(), updated_at: Date.now() }
    const payment = { ...order(), link_id: link.id }
    const event = { transaction_id: payment.id, at: Date.now(), source: 'import', status_from: null, status_to: 'pending', note: 'Legacy import' }
    const send = (body: unknown) => call('/api/admin/import', { method: 'POST', cookie, body })
    expect((await send({ links: [link], transactions: [{ ...payment, amount: -1 }] })).status).toBe(400)
    expect((await call('/api/links/LESSON')).status).toBe(404)
    expect((await send({ links: [link], transactions: [payment], events: [event] })).status).toBe(200)
    const second = await send({ links: [{ ...link, title: 'Materi diperbarui' }], transactions: [payment], events: [event] })
    expect(await second.json()).toEqual({ ok: true, counts: { links: 1, transactions: 1, events: 0 } })
    expect(await (await call('/api/links/LESSON')).json()).toMatchObject({ title: 'Materi diperbarui' })
    expect((await tx(payment.id))?.link_id).toBe('LESSON')
  })

  it('uses starter password confirmation before changing gateway credentials', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/pengaturan/duitku', { method: 'POST', cookie, body: { password: 'Incorrect-password-123!', merchantCode: 'TEST01', apiKey: '0123456789abcdef', mode: 'sandbox', paymentMethod: 'SP' } })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ ok: false, error: 'Password salah.' })
    expect(await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec("SELECT value FROM settings WHERE key = 'infaq.duitku'").toArray())).toEqual([])
  })

  it('encrypts provider keys with starter settings crypto and accepts the old key only during grace', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
      const sql = state.storage.sql as unknown as Sql
      const at = Date.now(), first = '0123456789abcdef', second = 'fedcba9876543210'
      await saveDuitku(sql, env, { merchantCode: 'TEST01', apiKey: first, mode: 'sandbox', paymentMethod: 'SP' }, at)
      await saveDuitku(sql, env, { merchantCode: 'TEST01', apiKey: second, mode: 'sandbox', paymentMethod: 'SP' }, at + 1)
      const saved = sql.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'infaq.duitku'").one().value
      expect(saved).not.toContain(first)
      expect(saved).not.toContain(second)
      expect((await duitkuConfig(sql, env, at + 2))?.webhookKeys).toEqual([second, first])
      expect((await duitkuConfig(sql, env, at + KEY_GRACE_MS + 2))?.webhookKeys).toEqual([second])
    })
  })
})
