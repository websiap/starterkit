import { describe, expect, it } from 'vitest'
import type { ApiCredentials, CallbackSecret, Merchant } from '@/features/merchants/contract'
import type { ListPage } from '@/features/list/contract'
import type { InvoiceRow } from '@/features/invoices/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'
import { STATIC_QRIS, external, inMain, setupMerchant } from './bridge'

async function member(admin: string, username: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

describe('merchants API', () => {
  it('creates, lists, updates, and deletes own merchants', async () => {
    const { cookie } = await bootstrapAdmin()
    const created = await call('/api/admin/merchants', { method: 'POST', cookie, body: { name: '  Toko Satu  ' } })
    expect(created.status).toBe(201)
    const merchant = await created.json<Merchant>()
    expect(merchant).toMatchObject({ name: 'Toko Satu', active: true, api_key_prefix: null, has_callback_secret: false, callback_url: null, qris_payload: null, outlet_id: null })
    expect(merchant.id).toMatch(/^m-[a-z0-9]{8}$/)
    expect((await (await call('/api/admin/merchants', { cookie })).json<Merchant[]>()).map(m => m.id)).toEqual([merchant.id])

    const updated = await call(`/api/admin/merchants/${merchant.id}`, { method: 'PUT', cookie, body: { name: 'Toko Dua', callback_url: 'https://shop.example/hook', qris_payload: STATIC_QRIS } })
    expect(await updated.json()).toMatchObject({ name: 'Toko Dua', callback_url: 'https://shop.example/hook', qris_payload: STATIC_QRIS })

    expect((await call(`/api/admin/merchants/${merchant.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/merchants/${merchant.id}`, { cookie })).status).toBe(404)
  })

  it('rejects invalid names, callback URLs, and QRIS payloads with a message', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const body of [{ name: '' }, { name: 'x'.repeat(81) }, { name: 'A', callback_url: 'ftp://x' }, { name: 'A', callback_url: 'https://u:p@x.example' }, { name: 'A', qris_payload: STATIC_QRIS.slice(0, -2) }]) {
      const response = await call('/api/admin/merchants', { method: 'POST', cookie, body })
      expect(response.status).toBe(400)
      expect(await response.json()).toHaveProperty('error')
    }
  })

  it('is for admins only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await member(admin, 'alice')
    const { merchant } = await setupMerchant(admin)
    expect((await call('/api/admin/merchants')).status).toBe(401)
    expect((await call('/api/admin/merchants', { method: 'POST', cookie: alice, body: { name: 'Toko Alice' } })).status).toBe(403)
    for (const [method, path] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['POST', '/api-key'], ['POST', '/callback-secret'], ['GET', '/invoices']] as const) {
      expect((await call(`/api/admin/merchants/${merchant.id}${path}`, { method, cookie: alice, body: method === 'PUT' ? { name: 'X' } : undefined })).status).toBe(403)
    }
    expect((await call(`/api/admin/merchants/${merchant.id}`, { cookie: admin })).status).toBe(200)
  })

  it('shows API credentials and the callback secret once and keeps only a key prefix', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant } = await setupMerchant(cookie)
    const credentials = await (await call(`/api/admin/merchants/${merchant.id}/api-key`, { method: 'POST', cookie })).json<ApiCredentials>()
    expect(credentials.api_key).toMatch(/^gbk_[0-9a-f]{40}$/)
    expect(credentials.api_secret).toMatch(/^gbs_[0-9a-f]{64}$/)
    const secret = await (await call(`/api/admin/merchants/${merchant.id}/callback-secret`, { method: 'POST', cookie })).json<CallbackSecret>()
    expect(secret.callback_secret).toMatch(/^gbc_[0-9a-f]{64}$/)

    const shown = await (await call(`/api/admin/merchants/${merchant.id}`, { cookie })).text()
    expect(shown).toContain(credentials.api_key.slice(0, 12))
    expect(shown).not.toContain(credentials.api_key)
    expect(shown).not.toContain(credentials.api_secret)
    expect(shown).not.toContain(secret.callback_secret)
    expect(JSON.parse(shown)).toMatchObject({ has_callback_secret: true })
    const stored = await inMain(sql => JSON.stringify(sql.exec('SELECT * FROM gb_merchants').toArray()))
    expect(stored).not.toContain(credentials.api_secret)
    expect(stored).not.toContain(secret.callback_secret)
  })

  it('lists a merchant’s invoices for the dashboard', async () => {
    const { cookie } = await bootstrapAdmin()
    const { merchant, credentials } = await setupMerchant(cookie)
    for (const [amount, label] of [[5000, 'Order 1'], [7000, 'Order 2']] as const) await external(credentials, 'POST', '/api/v1/external/invoices', { body: { amount, label } })
    const page = await (await call(`/api/admin/merchants/${merchant.id}/invoices?sort=total`, { cookie })).json<ListPage<InvoiceRow>>()
    expect(page.total).toBe(2)
    expect(page.items.map(i => i.label)).toEqual(['Order 1', 'Order 2'])
    expect(page.items[0]).not.toHaveProperty('qr_payload')
  })
})
