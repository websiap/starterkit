import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { BUYER_MESSAGES } from './buyer'
import { invalidateStorefront } from './cache'
import type { Editor } from './contract'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 6: Area Pembeli (SPEC 11). TC-17 (same answer, mail only to known emails), TC-18 (code life, once, 5 tries),
// TC-19 (own paid products only), TC-20 (a buyer session never opens admin APIs).
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => inDb((s) => { const value = fn(s.sql); invalidateStorefront(s.sql); return value })

let admin = ''
let home = 0
const FILE_KEY = 'd-' + 'ef'.repeat(16)
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  await sqlOf((sql) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
  })
  await env.FILES.put(FILE_KEY, 'isi e-book', { customMetadata: { name: 'Resep.pdf' } })
})

async function product(title: string, files: object[]) {
  const r = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, title, priceType: 'fixed', price: 0, files, askName: 'off' } })
  expect(r.status, await r.clone().text()).toBe(201)
  return (await r.json<{ product: Product }>()).product
}
/** A free order is paid at once (SPEC 8). */
async function buy(code: string, email: string) {
  const r = await call('/api/kios/pesanan', { method: 'POST', body: { code, quantity: 1, email, method: 'free', consent: true } })
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ number: string; secret: string }>()
}
const codeMails = (email: string) => sqlOf((sql) => sql.exec<{ text_body: string }>("SELECT text_body FROM mail_outbox WHERE ref = 'kios:buyer-code' AND to_address = ? ORDER BY id", email).toArray())
const lastCode = async (email: string) => /: (\d{6})/.exec((await codeMails(email)).at(-1)!.text_body)![1]!
const ask = (email: string, ip = '203.0.113.7') => call('/api/kios/member/kode', { method: 'POST', body: { email }, ip })
const enter = (email: string, code: string, ip = '203.0.113.7') => call('/api/kios/member/masuk', { method: 'POST', body: { email, code }, ip })
async function signedIn(email: string) {
  await ask(email)
  const r = await enter(email, await lastCode(email))
  expect(r.status).toBe(200)
  return /kios_pembeli=([0-9a-f]{64})/.exec(r.headers.get('set-cookie') ?? '')![0]
}

describe('area pembeli', () => {
  it('answers a code request the same for known and unknown emails, and mails only known ones (TC-17)', async () => {
    const p = await product('E-Book', [{ kind: 'link', name: 'Link', url: 'https://drive.example.com/x' }])
    await buy(p.code, 'budi@example.com')
    // The order's own email cannot go out here, which changes the answer for everyone (mail.test.ts, TC-73).
    await sqlOf((sql) => sql.exec('DELETE FROM mail_outbox'))
    const known = await ask('Budi@Example.com')
    const unknown = await ask('orang@lain.test')
    expect(known.status).toBe(200)
    expect(unknown.status).toBe(200)
    expect(await known.json()).toEqual({ message: BUYER_MESSAGES.sent })
    expect(await unknown.json()).toEqual({ message: BUYER_MESSAGES.sent })
    expect(await codeMails('budi@example.com')).toHaveLength(1)
    expect(await codeMails('orang@lain.test')).toHaveLength(0)
    expect((await ask('bukan email')).status).toBe(422)
    // Limited per email, also for an unknown one.
    for (let i = 0; i < 2; i++) expect((await ask('orang@lain.test', `198.51.100.${i}`)).status).toBe(200)
    expect((await ask('orang@lain.test', '198.51.100.9')).status).toBe(429)
  })

  it('takes a code once, before it expires, and stops after 5 wrong tries (TC-18)', async () => {
    const p = await product('E-Book', [{ kind: 'link', name: 'Link', url: 'https://drive.example.com/x' }])
    await buy(p.code, 'budi@example.com')
    await ask('budi@example.com')
    const code = await lastCode('budi@example.com')
    const wrong = code === '000000' ? '000001' : '000000'
    const refused = await enter('budi@example.com', wrong)
    expect(refused.status).toBe(401)
    expect(await refused.json()).toEqual({ error: BUYER_MESSAGES.code })
    const ok = await enter('budi@example.com', code)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('set-cookie')).toMatch(/kios_pembeli=[0-9a-f]{64}; Max-Age=2592000; Path=\/; HttpOnly; SameSite=Lax/)
    expect((await enter('budi@example.com', code)).status).toBe(401)

    await ask('budi@example.com')
    const second = await lastCode('budi@example.com')
    const other = second === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) expect((await enter('budi@example.com', other)).status).toBe(401)
    expect((await enter('budi@example.com', second)).status).toBe(401)

    await ask('budi@example.com')
    const third = await lastCode('budi@example.com')
    await sqlOf((sql) => sql.exec('UPDATE kios_buyer_codes SET expires_at = 1'))
    expect((await enter('budi@example.com', third)).status).toBe(401)
  })

  it('shows and downloads only the buyer\'s own paid products; everything else is 404 (TC-19)', async () => {
    const ebook = await product('E-Book Resep', [{ kind: 'upload', key: FILE_KEY, name: 'Resep.pdf', size: 1 }, { kind: 'link', name: 'Grup', url: 'https://chat.example.com/g' }])
    const kelas = await product('Kelas Foto', [{ kind: 'link', name: 'Kelas', url: 'https://kelas.example.com/rahasia' }])
    await buy(ebook.code, 'budi@example.com')
    await buy(kelas.code, 'sari@example.com')
    const fileId = await sqlOf((sql) => sql.exec<{ id: number }>("SELECT id FROM kios_product_files WHERE kind = 'upload'").one().id)

    const budi = await signedIn('budi@example.com')
    const page = await (await call('/member', { cookie: budi })).text()
    expect(page).toContain('Pembelian Saya')
    expect(page).toContain('E-Book Resep')
    expect(page).toContain(`/member/unduh/${fileId}`)
    expect(page).toContain('https://chat.example.com/g')
    expect(page).not.toContain('Kelas Foto')
    expect(page).not.toContain('kelas.example.com')
    const download = await call(`/member/unduh/${fileId}`, { cookie: budi })
    expect(download.status).toBe(200)
    expect(download.headers.get('content-disposition')).toContain('attachment; filename="Resep.pdf"')
    expect(await download.text()).toBe('isi e-book')

    const sari = await signedIn('sari@example.com')
    expect((await call(`/member/unduh/${fileId}`, { cookie: sari })).status).toBe(404)
    expect((await call(`/member/unduh/${fileId}`)).status).toBe(404)
    expect((await call('/member/unduh/999999', { cookie: budi })).status).toBe(404)
    // Signed out: the sign-in form, and no file.
    expect(await (await call('/member')).text()).toContain('Kirim kode')
    expect((await call('/api/kios/member/keluar', { method: 'POST', cookie: budi })).status).toBe(200)
    expect((await call(`/member/unduh/${fileId}`, { cookie: budi })).status).toBe(404)
    expect(await (await call('/member', { cookie: budi })).text()).toContain('Kirim kode')
  })

  it('lists unpaid orders with their order page, without files', async () => {
    const p = await product('E-Book', [{ kind: 'link', name: 'Link', url: 'https://drive.example.com/rahasia' }])
    await sqlOf((sql) => sql.exec('UPDATE kios_products SET price = 25000'))
    await call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin, body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina' }], uniqueCode: false, expiryHours: 24 } })
    const r = await call('/api/kios/pesanan', { method: 'POST', body: { code: p.code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true } })
    const o = await r.json<{ number: string; secret: string }>()
    const page = await (await call('/member', { cookie: await signedIn('budi@example.com') })).text()
    expect(page).toContain('Menunggu pembayaran')
    expect(page).toContain(`/pesanan/${o.number}?s=${o.secret}`)
    expect(page).not.toContain('drive.example.com/rahasia')
  })

  it('never lets a buyer session into admin APIs (TC-20)', async () => {
    const p = await product('E-Book', [{ kind: 'link', name: 'Link', url: 'https://drive.example.com/x' }])
    await buy(p.code, 'budi@example.com')
    const budi = await signedIn('budi@example.com')
    for (const path of ['/api/admin/kios/pesanan', '/api/admin/kios/pembayaran', '/api/admin/kios/halaman']) {
      expect((await call(path, { cookie: budi })).status).toBe(401)
      expect((await call(path)).status).toBe(401)
    }
  })
})
