// Pages a buyer reads promise an email only while the store sends it, and never show the mail settings.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { emailDefinition } from './email-templates'
import type { CheckoutPreview } from './order'
import { productInput, readyStore } from './order.sample'
import type { Product } from './contract'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const MAIL = { 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' }
const set = (values: Record<string, unknown>) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => {
  for (const [key, value] of Object.entries(values)) putSetting(state.storage.sql, key, value, null)
})
const template = async (key: string, enabled: boolean) => {
  const { subject, body } = emailDefinition(key)!
  expect((await call(`/api/admin/shopkit/email-templates/${key}`, { method: 'PUT', cookie: admin, body: { subject, body, enabled } })).status).toBe(200)
}
const html = async (path: string, cookie = '') => (await call(path, { cookie })).text()

describe('email promises', () => {
  it('checkout and invoice promise it only when the store sends it', async () => {
    const { product, order } = await readyStore(admin)
    const { url } = await order()
    const ebook = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(0, {
      name: 'Ebook', digital: true, trackStock: false, digitalFiles: [{ kind: 'link', name: 'Kelas', url: 'https://example.com/kelas' }], weightRules: [{ opts: [], grams: 0 }],
    }) })).json<Product>()
    const preview = async (code: string) => (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines: [{ code, combo: [], qty: 1 }], district: null } })).json<CheckoutPreview>()
    const emailed = async () => [(await preview(product.code)).emailed, (await preview(ebook.code)).emailed]
    expect(await emailed()).toEqual([false, false])
    const off = await html(url)
    expect(off).toContain('Simpan alamat halaman ini.')
    expect(off).toContain(`data-copy="http://example.com${url}"`)

    // Switched on without a server to send with is still off.
    await set({ 'mail.enabled': true })
    expect(await emailed()).toEqual([false, false])
    await set(MAIL)
    expect(await emailed()).toEqual([true, true])
    expect(await html(url)).not.toContain('Simpan alamat halaman ini.')
    expect(JSON.stringify(await preview(product.code)) + await html(url)).not.toMatch(/smtp\.toko\.id|noreply@toko\.id/)

    await template('order_digital', false)
    expect(await emailed()).toEqual([true, false])
    await template('order_invoice', false)
    expect(await emailed()).toEqual([false, false])
  })

  it('an unpaid digital order says where its files come', async () => {
    await readyStore(admin)
    const ebook = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(0, {
      name: 'Ebook', digital: true, trackStock: false, digitalFiles: [{ kind: 'link', name: 'Kelas', url: 'https://example.com/kelas' }], weightRules: [{ opts: [], grams: 0 }],
    }) })).json<Product>()
    const placed = await call('/api/shopkit/checkout', { method: 'POST', body: { email: 'budi@example.com', name: 'Budi', phone: '0812 3456 7890', district: '', address: '', postalCode: '',
      dropshipper: null, note: '', newsletter: false, lines: [{ code: ebook.code, combo: [], qty: 1 }], shipping: 'digital', payment: 'transfer', expectedTotal: 50_000 } })
    expect(placed.status).toBe(201)
    const { url } = await placed.json<{ url: string }>()
    expect(await html(url)).not.toContain('dikirim ke email')
    await set(MAIL)
    expect(await html(url)).toContain('dikirim ke email budi@example.com')
  })

  it('Lupa Password and Daftar Reseller say what the store can do', async () => {
    expect(await html('/akun/lupa-password')).toContain('Toko ini belum bisa mengirim email.')
    expect(await html('/akun/lupa-password')).not.toContain('data-page="forgot"')
    await readyStore(admin)
    const form = await (await call('/api/admin/shopkit/reseller-form', { cookie: admin })).json<Record<string, unknown>>()
    expect((await call('/api/admin/shopkit/reseller-form', { method: 'PUT', cookie: admin, body: { ...form, enabled: true } })).status).toBe(200)
    const buyer = cookieOf(await call('/api/shopkit/account/signup', { method: 'POST', body: { name: 'Siti', email: 'siti@example.com', password: 'Rahasia-Toko-123', newsletter: false } }))
    expect(await html('/daftar-reseller')).not.toContain('email')
    expect((await call('/api/shopkit/reseller-application', { method: 'POST', cookie: buyer, body: { phone: '0812 3456 7890', district: '35.78.01', answers: { rencana: 'Jualan online' } } })).status).toBeLessThan(300)
    expect(await html('/daftar-reseller', buyer)).toContain('Buka lagi halaman ini nanti')
    await set(MAIL)
    expect(await html('/daftar-reseller', buyer)).toContain('Kami kabari lewat email ke siti@example.com')
    expect(await html('/akun/lupa-password')).toContain('data-page="forgot"')
  })
})
