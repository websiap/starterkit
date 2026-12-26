import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { invalidateStorefront } from './cache'
import type { Editor } from './contract'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import { INLINE_SCRIPTS } from './site/inline'
import { contentPolicy } from './site/policy'
import { choiceText, mayTrack, purchaseId, readChoice, type Tracking } from './tracking'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Phase 16: Meta Pixel and GA4. TC-43 (nothing without ids), TC-44 (same HTML for everyone, only that service's hosts),
// TC-45 (order page, Area Pembeli, /admin), TC-61 (the mode). The browser's part, TC-46, 47, 62, 63, is checked by hand.
const META = '123456789012345', GA = 'G-ABC123DEF4'
const HOSTS = /facebook|google/
let admin = '', product: Product
beforeEach(async () => {
  forgetStorefront()
  admin = (await bootstrapAdmin()).cookie
  await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(state.storage.sql, key, value, null)
    invalidateStorefront(state.storage.sql)
  })
  await call('/api/admin/kios/pembayaran', { method: 'PUT', cookie: admin, body: { accounts: [{ id: null, bank: 'BCA', number: '1234567890', name: 'Dina' }], uniqueCode: false, expiryHours: 24 } })
  const home = (await (await call('/api/admin/kios/halaman', { cookie: admin })).json<Editor>()).pages[0].id
  const made = await call('/api/admin/kios/produk', { method: 'POST', cookie: admin, body: { pageId: home, title: 'E-Book </script>', priceType: 'fixed', price: 0, askName: 'off', successMessage: 'Selamat belajar', files: [{ kind: 'link', name: 'Unduh', url: 'https://drive.example.com/file' }] } })
  product = (await made.json<{ product: Product }>()).product
})
const save = (changes: Record<string, unknown>) => call('/api/admin/settings/kios-tracking', { method: 'PUT', cookie: admin, body: { changes } })
async function set(changes: Record<string, unknown>) { const r = await save(changes); expect(r.status, await r.clone().text()).toBe(200); forgetStorefront() }
async function get(path: string, cookie?: string) {
  const r = await call(path, { cookie }), text = await r.text()
  const config = /<script type="application\/json" id="k-tracking">(.*?)<\/script>/.exec(text)?.[1]
  return { status: r.status, text, policy: r.headers.get('Content-Security-Policy') ?? '', cache: r.headers.get('Cache-Control'), referrer: r.headers.get('Referrer-Policy'), config: config ? JSON.parse(config) as Tracking & { view: unknown } : null }
}
const publicPages = () => ['/', `/p/${product.code}`, `/p/${product.code}/checkout`, `/p/${product.code}/ulasan`, '/terima-kasih']
async function order() {
  const r = await call('/api/kios/pesanan', { method: 'POST', body: { code: product.code, quantity: 1, email: 'budi@example.com', method: 'transfer', consent: true } })
  expect(r.status, await r.clone().text()).toBe(201)
  return r.json<{ number: string; secret: string }>()
}

describe('tracking', () => {
  it('leaves nothing on a page without ids, and refuses a malformed id (TC-43)', async () => {
    for (const path of publicPages()) {
      const p = await get(path)
      expect(p.status, path).toBe(200)
      expect(p.text, path).not.toMatch(/k-tracking|k-privacy|lacak/)
      expect(p.policy, path).toContain("default-src 'self'")
      expect(p.policy, path).not.toMatch(HOSTS)
    }
    const refused = async (changes: Record<string, unknown>) => { const r = await save(changes); expect(r.ok).toBe(false); return r.text() }
    for (const id of ['12345', '<script>', '123456789012345678901', 'abc1234']) expect(await refused({ 'kios.metaPixelId': id })).toContain('Meta Pixel ID hanya angka, 6 sampai 20 digit.')
    for (const id of ['UA-123-1', 'G-', 'g-abc123', 'GTM-ABC123', 'G-ABC"><script>']) expect(await refused({ 'kios.googleId': id })).toContain('Gunakan ID berformat G-XXXXXXXXXX.')
    forgetStorefront()
    expect((await get('/')).config).toBeNull()
  })

  it('serves one HTML to everybody, publicly cached, with only the hosts in use (TC-44)', async () => {
    const paid = await order()
    for (const mode of ['ask', 'direct']) {
      await set({ 'kios.metaPixelId': META, 'kios.googleId': '', 'kios.trackingMode': mode })
      for (const path of publicPages()) {
        const p = await get(path), other = await get(path, `${admin}; kios_pembeli=${'a'.repeat(64)}; _fbp=x; _ga=y`)
        expect(p.cache, path).toMatch(/^public, max-age=60/)
        // The countdown and dates aside, nothing depends on the visitor.
        expect(other.text, path).toBe(p.text)
        expect(p.config, path).toMatchObject({ meta: META, google: '', mode })
        expect(p.policy, path).toContain('https://connect.facebook.net')
        expect(p.policy, path).not.toContain('google')
        // The ids only: no tag in the HTML itself.
        expect(p.text, path).not.toMatch(/connect\.facebook\.net|googletagmanager/)
        expect(p.text, path).not.toContain(paid.secret)
      }
    }
    await set({ 'kios.metaPixelId': '', 'kios.googleId': GA })
    const p = await get('/')
    expect(p.policy).toContain('https://www.googletagmanager.com')
    expect(p.policy).not.toContain('facebook')
    // What a page tells the tags.
    expect(p.config!.view).toBeNull()
    const item = { code: product.code, title: 'E-Book </script>', quantity: 1, price: 0 }
    expect((await get(`/p/${product.code}`)).config!.view).toEqual({ event: 'product', item })
    expect((await get(`/p/${product.code}/checkout`)).config!.view).toEqual({ event: 'checkout', item })
  })

  it('never puts tags on the order page, Area Pembeli, or /admin, whatever the ids (TC-45)', async () => {
    const paid = await order()
    await set({ 'kios.metaPixelId': META, 'kios.googleId': GA, 'kios.trackingMode': 'direct' })
    const page = `/pesanan/${paid.number}?s=${paid.secret}`
    for (const [path, status] of [[page, 200], [`/pesanan/${paid.number}?s=salah`, 404], ['/member', 200]] as const) {
      const p = await get(path)
      expect(p.status, path).toBe(status)
      expect(p.text, path).not.toMatch(/k-tracking|lacak|k-privacy/)
      expect(p.policy, path).toContain("script-src 'self'")
      expect(p.policy, path).not.toMatch(/https?:/)
      expect(p.referrer, path).toBe('strict-origin')
      expect(p.cache, path).toBe('no-store')
    }
    for (const path of ['/admin', '/admin/settings', '/login']) expect((await get(path, admin)).text, path).not.toMatch(/k-tracking|lacak\.ts|connect\.facebook/)

    // What the order page may hand over, without the order's number, secret, or buyer.
    const handed = /id="k-paid">(.*?)<\/script>/.exec((await get(page)).text)![1]!
    expect(JSON.parse(handed)).toEqual({ mode: 'direct', id: await purchaseId(paid.secret), total: 0, message: 'Selamat belajar', items: [{ code: product.code, title: 'E-Book </script>', quantity: 1, price: 0 }] })
    for (const secret of [paid.number, paid.secret, 'budi@']) expect(handed).not.toContain(secret)
    await set({ 'kios.metaPixelId': '', 'kios.googleId': '' })
    expect((await get(page)).text).not.toContain('k-paid')
  })

  it('asks first until the creator changes the mode, and keeps a visitor\'s choice (TC-61)', async () => {
    await set({ 'kios.googleId': GA })
    expect((await get('/')).config!.mode).toBe('ask')
    const settings = await (await call('/api/admin/settings', { cookie: admin })).text()
    expect(settings).toContain('kios.trackingMode')
    expect((await save({ 'kios.trackingMode': 'kapan-saja' })).ok).toBe(false)
    await set({ 'kios.trackingMode': 'direct' })
    expect((await get('/')).config!.mode).toBe('direct')

    const now = 1_800_000_000_000, day = 86_400_000
    expect([null, 'x', '{}', '{"choice":"ya","at":1}'].map((s) => readChoice(s, now))).toEqual([null, null, null, null])
    for (const choice of ['yes', 'no'] as const) {
      expect(readChoice(choiceText(choice, now), now + 179 * day)).toBe(choice)
      expect(readChoice(choiceText(choice, now), now + 180 * day)).toBeNull()
      for (const mode of ['ask', 'direct'] as const) expect(mayTrack(choice, mode)).toBe(choice === 'yes')
    }
    expect([mayTrack(null, 'ask'), mayTrack(null, 'direct')]).toEqual([false, true])
  })

  it('allows the inline scripts by hash in the built app, and only those (TC-47)', async () => {
    const built = await contentPolicy('public', { meta: META, google: GA, mode: 'ask' }, false)
    const scripts = built.split('; ').find((r) => r.startsWith('script-src'))!
    expect(scripts).not.toContain('unsafe')
    expect(scripts.match(/'sha256-[A-Za-z0-9+/]{43}='/g)).toHaveLength(INLINE_SCRIPTS.length)
    expect((await contentPolicy('private', null, false)).split('; ')).toContain("script-src 'self'")
    // Every inline script on the pages is one of them, whatever the page.
    for (const path of publicPages()) for (const [, attributes, body] of (await get(path)).text.matchAll(/<script([^>]*)>([^]*?)<\/script>/g))
      if (body && !attributes!.includes('application/json') && !attributes!.includes('type="module"')) expect(INLINE_SCRIPTS, path).toContain(body)
  })
})
