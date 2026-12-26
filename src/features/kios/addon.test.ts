import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { ADDON_MESSAGES } from './addon'
import { invalidateStorefront } from './cache'
import type { Editor } from './contract'
import { FILE_MESSAGES } from './files'
import { ORDER_MESSAGES, type OrderDetail } from './order'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 12: add-ons. TC-32 (form rules), TC-33 (the server's sum, foreign and removed ones, required), TC-34 (files only
// for buyers of the add-on), TC-35 (free product, vouchers), TC-36 (named everywhere without files; duplicate).
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
  const value = fn(state.storage.sql); invalidateStorefront(state.storage.sql); return value
})
const KEY = 'd-' + 'ab'.repeat(16), KEY2 = 'd-' + 'cd'.repeat(16)

let admin = ''
let home = 0
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  await sqlOf((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    sql.exec("UPDATE users SET profile_email = 'kreator@kios.test'")
  })
  const r = await call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin,
    body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina Pratiwi' }], uniqueCode: false, expiryHours: 24 } })
  expect(r.status).toBe(200)
  await Promise.all([env.FILES.put(KEY, 'isi template'), env.FILES.put(KEY2, 'isi lain')])
})

const TEMPLATE = { id: null, name: 'Template Canva', description: '20 halaman', price: 10000, files: [
  { kind: 'upload', name: 'Template.zip', key: KEY, size: 1 }, { kind: 'link', name: 'Panduan', url: 'https://drive.example.com/rahasia-addon' }] }
const CONSULT = { id: null, name: 'Konsultasi', description: '', price: 0, files: [] }
const body = (changes: Record<string, unknown> = {}) => ({ title: 'E-Book', priceType: 'fixed', price: 50000, askName: 'off',
  files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }], addons: [TEMPLATE, CONSULT], ...changes })
const add = (changes: Record<string, unknown>) => call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, ...body(changes) } })
async function product(changes: Record<string, unknown> = {}) {
  const r = await add(changes)
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product }>()).product
}
const save = async (p: Product, changes: Record<string, unknown>) => {
  const r = await call(`/api/admin/kios/produk/${p.id}`, { method: 'PUT', cookie: admin, body: { ...p, ...changes } })
  expect(r.status, await r.clone().text()).toBe(200)
  return r.json<Product>()
}
const ids = (p: Product) => p.addons.map((a) => a.id!)
const order = (code: string, changes: Record<string, unknown> = {}, ip = '203.0.113.1') => call('/api/kios/pesanan', { method: 'POST', ip,
  body: { code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true, ...changes } })
async function ordered(code: string, changes: Record<string, unknown> = {}, ip?: string) {
  const r = await order(code, changes, ip)
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ number: string; secret: string }>()
}
const refused = async (code: string, changes: Record<string, unknown>) => { const r = await order(code, changes); expect(r.status).toBe(422); return (await r.json<{ error: string }>()).error }
const detail = async (number: string) => (await call(`/api/admin/kios/pesanan/${number}`, { cookie: admin })).json<OrderDetail>()
const confirm = async (number: string) => expect((await call(`/api/admin/kios/pesanan/${number}/aksi`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })).status).toBe(200)
async function signedIn(email: string) {
  await call('/api/kios/member/kode', { method: 'POST', body: { email } })
  const text = await sqlOf((sql) => sql.exec<{ text_body: string }>("SELECT text_body FROM mail_outbox WHERE ref = 'kios:buyer-code' AND to_address = ? ORDER BY id DESC LIMIT 1", email).one().text_body)
  const r = await call('/api/kios/member/masuk', { method: 'POST', body: { email, code: /: (\d{6})/.exec(text)![1] } })
  expect(r.status).toBe(200)
  return /kios_pembeli=([0-9a-f]{64})/.exec(r.headers.get('set-cookie') ?? '')![0]
}
const area = async (cookie: string) => (await call('/member', { cookie })).text()
const downloads = (html: string) => [...html.matchAll(/href="(\/member\/unduh\/add-on\/\d+)"/g)].map((m) => m[1]!)

describe('the add-on form', () => {
  it('refuses each broken rule with its message (TC-32)', async () => {
    const wrong = async (addon: Record<string, unknown>) => { const r = await add({ addons: [{ ...CONSULT, ...addon }] }); expect(r.status).toBe(422); return (await r.json<{ error: string }>()).error }
    expect(await wrong({ name: ' ' })).toBe(ADDON_MESSAGES.name)
    expect(await wrong({ name: 'x'.repeat(101) })).toBe(ADDON_MESSAGES.nameTooLong)
    expect(await wrong({ description: 'x'.repeat(301) })).toBe(ADDON_MESSAGES.description)
    for (const price of [999, -1, 1.5]) expect(await wrong({ price })).toBe(ADDON_MESSAGES.price)
    expect(await wrong({ price: 100_000_001 })).toBe(ADDON_MESSAGES.priceTooHigh)
    const link = { kind: 'link', name: 'L', url: 'https://example.com/a' }
    expect(await wrong({ files: Array(6).fill(link) })).toBe(ADDON_MESSAGES.files)
    expect(await wrong({ files: [{ ...link, url: 'javascript:alert(1)' }] })).toBe(FILE_MESSAGES.url)
    expect(await wrong({ files: [{ kind: 'upload', name: 'x', key: 'd-' + '99'.repeat(16), size: 1 }] })).toBe(FILE_MESSAGES.fileMissing)
    const many = await add({ addons: Array(11).fill(CONSULT) })
    expect((await many.json<{ error: string }>()).error).toBe(ADDON_MESSAGES.tooMany)
    const none = await add({ addons: [], addonRequired: true })
    expect((await none.json<{ error: string }>()).error).toBe(ADDON_MESSAGES.required)
  })

  it('keeps ids and order when saved, and takes the file size from storage', async () => {
    const p = await product()
    expect(p.addons).toMatchObject([{ name: 'Template Canva', price: 10000, files: [{ key: KEY, size: 12 }, { kind: 'link' }] }, { name: 'Konsultasi', files: [] }])
    const [template, consult] = p.addons
    const saved = await save(p, { addons: [{ ...consult, name: 'Konsultasi 1 jam' }, template, { ...CONSULT, name: 'Baru' }] })
    expect(saved.addons.map((a) => a.name)).toEqual(['Konsultasi 1 jam', 'Template Canva', 'Baru'])
    expect(ids(saved).slice(0, 2)).toEqual([consult!.id, template!.id])
  })
})

describe('ordering add-ons', () => {
  it('adds up the server prices, each add-on once (TC-33)', async () => {
    const p = await product()
    const [template, consult] = ids(p)
    const page = await (await call(`/p/${p.code}/checkout`)).text()
    expect(page).toContain('Template Canva')
    expect(page).toContain('+Rp10.000')
    expect(page).not.toContain('checked="" name="addon"')
    expect(page).not.toContain('rahasia-addon')
    expect(page).not.toContain('Template.zip')
    const o = await ordered(p.code, { quantity: 3, addons: [template, template, consult], addonPrice: 1, expectedTotal: 160000 })
    expect(await detail(o.number)).toMatchObject({ subtotal: 160000, total: 160000, addons: [{ name: 'Template Canva', price: 10000 }, { name: 'Konsultasi', price: 0 }] })
    expect((await detail((await ordered(p.code)).number))).toMatchObject({ subtotal: 50000, addons: [] })
  })

  it('refuses a removed or foreign add-on, and an order without a required one (TC-33)', async () => {
    const p = await product({ addonRequired: true })
    const other = await product({ title: 'Lain' })
    expect(await refused(p.code, {})).toBe(ADDON_MESSAGES.choose)
    for (const addons of [[ids(other)[0]], [999], ['x'], [ids(p)[0], null]]) expect(await refused(p.code, { addons })).toBe(ADDON_MESSAGES.missing)
    const template = ids(p)[0]!
    await save(p, { addons: p.addons.slice(1) })
    expect(await refused(p.code, { addons: [template] })).toBe(ADDON_MESSAGES.missing)
  })

  it('answers a changed add-on price like any changed price, and keeps it in past orders', async () => {
    const p = await product()
    const template = ids(p)[0]!
    const o = await ordered(p.code, { addons: [template], expectedTotal: 60000 })
    await save(p, { addons: [{ ...p.addons[0], name: 'Template Baru', price: 15000 }] })
    const r = await order(p.code, { addons: [template], expectedTotal: 60000 })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ error: ORDER_MESSAGES.changed, product: { addons: [{ id: template, price: 15000 }] } })
    expect(await detail(o.number)).toMatchObject({ total: 60000, addons: [{ name: 'Template Canva', price: 10000 }] })
  })

  it('needs a payment method for a free product with a paid add-on, and counts add-ons for vouchers (TC-35)', async () => {
    const p = await product({ price: 0 })
    const [template, consult] = ids(p)
    expect(await refused(p.code, { method: '', addons: [template] })).toBe(ORDER_MESSAGES.method)
    expect(await detail((await ordered(p.code, { method: '', addons: [consult] })).number)).toMatchObject({ status: 'paid', method: 'free', total: 0 })
    expect(await detail((await ordered(p.code, { addons: [template] })).number)).toMatchObject({ status: 'pending', total: 10000 })

    // The product's own minimum is not met by an add-on.
    const own = await product({ priceType: 'pwyw', minPrice: 20000, suggestedPrice: 20000 })
    expect(await refused(own.code, { amount: 15000, addons: [ids(own)[0]] })).toBe('Minimal pembayaran Rp20.000.')

    const v = await call('/api/admin/kios/voucher', { method: 'POST', cookie: admin, body: { name: 'Diskon', code: 'HEMAT10', kind: 'percent', value: 10, minTotal: 60000, shown: true } })
    expect(v.status).toBe(201)
    const paid = await product()
    expect((await order(paid.code, { voucher: 'HEMAT10' }, '203.0.113.9')).status).toBe(422)
    const o = await ordered(paid.code, { voucher: 'HEMAT10', addons: [ids(paid)[0]] }, '203.0.113.9')
    expect(await detail(o.number)).toMatchObject({ subtotal: 60000, discount: 6000, total: 54000 })
  })
})

describe('what a buyer gets', () => {
  it('gives an add-on and its files only to a buyer who paid for it, also after it is removed (TC-34)', async () => {
    const p = await product()
    const [template, consult] = ids(p)
    const o = await ordered(p.code, { addons: [template, consult] })
    const plain = await ordered(p.code, { email: 'sari@example.com' })
    const budi = await signedIn('budi@example.com')
    expect(await area(budi)).not.toContain('rahasia-addon')
    const fileId = await sqlOf((sql) => sql.exec<{ id: number }>("SELECT id FROM kios_addon_files WHERE kind = 'upload'").one().id)
    const path = `/member/unduh/add-on/${fileId}`
    expect((await call(path, { cookie: budi })).status).toBe(404)

    await confirm(o.number); await confirm(plain.number)
    const html = await area(budi)
    expect(html).toContain('Add-on: Template Canva')
    expect(html).toContain('Add-on: Konsultasi')
    expect(html).toContain('rahasia-addon')
    expect(downloads(html)).toEqual([path])
    const file = await call(path, { cookie: budi })
    expect(file.status).toBe(200)
    expect(await file.text()).toBe('isi template')
    expect(file.headers.get('Cache-Control')).toBe('private, no-store')

    const sari = await signedIn('sari@example.com')
    expect(await area(sari)).not.toContain('Template Canva')
    for (const cookie of [sari, admin, undefined]) expect((await call(path, { cookie })).status).toBe(404)
    // The id belongs to the add-on's files only.
    expect((await call(`/member/unduh/${fileId}`, { cookie: budi })).status).toBe(404)

    await save(p, { addons: [] })
    expect(await area(budi)).toContain('rahasia-addon')
    expect((await call(path, { cookie: budi })).status).toBe(200)
    expect(await env.FILES.head(KEY)).not.toBeNull()
  })

  it('names add-ons on the order page, emails, detail, and CSV, without files (TC-36)', async () => {
    const p = await product()
    const o = await ordered(p.code, { addons: ids(p) })
    await confirm(o.number)
    const page = await (await call(`/pesanan/${o.number}?s=${o.secret}`)).text()
    const csv = await (await call('/api/admin/kios/pesanan/csv', { cookie: admin })).text()
    const mail = await sqlOf((sql) => sql.exec<{ text_body: string; html_body: string }>('SELECT * FROM mail_outbox ORDER BY id').toArray())
    expect(page).toContain('Add-on: Template Canva')
    expect(csv).toContain('"Template Canva (Rp10.000), Konsultasi (Gratis)"')
    expect(mail).toHaveLength(2)
    for (const m of mail) expect(m.text_body).toContain('Add-on: Template Canva (Rp10.000), Konsultasi (Gratis)')
    for (const text of [page, csv, JSON.stringify(mail), JSON.stringify(await detail(o.number))]) {
      expect(text).not.toContain('rahasia-addon')
      expect(text).not.toContain(KEY)
    }
  })

  it('copies add-ons with a duplicated product, and removes only files nothing uses (TC-36)', async () => {
    const p = await product({ addonRequired: true })
    const { blockId } = await (await call(`/api/admin/kios/produk/${p.id}`, { cookie: admin })).json<{ blockId: number }>()
    const copy = await (await call(`/api/admin/kios/blok/${blockId}/aksi`, { method: 'POST', cookie: admin, body: { kind: 'duplicate' } })).json<{ productId: number }>()
    const twin = await (await call(`/api/admin/kios/produk/${copy.productId}`, { cookie: admin })).json<Product>()
    expect(twin.addonRequired).toBe(true)
    expect(twin.addons.map(({ id: _, ...a }) => a)).toEqual(p.addons.map(({ id: _, ...a }) => a))
    expect(ids(twin).some((id) => ids(p).includes(id))).toBe(false)

    await save(p, { addons: [], addonRequired: false })
    expect(await env.FILES.head(KEY)).not.toBeNull()
    await save(twin, { addons: [], addonRequired: false })
    await vi.waitFor(async () => expect(await env.FILES.head(KEY)).toBeNull())
  })
})
