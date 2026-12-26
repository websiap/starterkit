import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings } from './contract'
import type { OrderCreated } from './order'
import { readyStore } from './order.sample'
import { choiceText, mayTrack, readChoice, TAG_FRAME, trackingNames, type PageTracking, type Tracking } from './tracking'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// Apps > Pelacakan: TC-17 (nothing without ids), TC-18 (one HTML for everybody, still cached), TC-19 (never on a buyer's
// own pages). What the browser sends (TC-21) is checked in a browser.
const IDS: Tracking = { meta: '123456789012345', tiktok: 'C4A1B2C3D4E5F6G7H8J0', google: 'G-ABC123DEF4', mode: 'ask' }
const TRACE = /shopkit-tracking|site\/tracking|shopkit-privacy|Pengaturan privasi|123456789012345|C4A1B2C3D4E5F6G7H8J0|G-ABC123DEF4/
const FOREIGN = /facebook\.|tiktok\.|google-analytics|googletagmanager/
let admin = '', store: Awaited<ReturnType<typeof readyStore>>, order: OrderCreated
const send = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/shopkit/${path}`, { method, cookie: admin, ...(body === undefined ? {} : { body }) })
const make = async (path: string, body: unknown) => { const r = await send(path, 'POST', body); expect([path, r.ok]).toEqual([path, true]) }
const save = async (input: Partial<Tracking>) => { const r = await send('tracking', 'PUT', { ...IDS, ...input }); expect(r.status).toBe(200); return r.json<Tracking>() }
async function get(path: string, cookie?: string) {
  const r = await call(path, { cookie }), text = await r.text()
  const config = /<script id="shopkit-tracking" type="application\/json">(.*?)<\/script>/.exec(text)?.[1]
  return { status: r.status, text, cache: r.headers.get('Cache-Control'), referrer: r.headers.get('Referrer-Policy'), config: config ? JSON.parse(config) as PageTracking : null }
}
/** Every page that may run tags, by its route file. */
const TAGGED = {
  'index.tsx': '/', 'produk/index.tsx': '/produk', 'produk/[slug].tsx': '/produk/kaos', 'produk/[slug]/ulasan.tsx': '/produk/kaos/ulasan', 'kategori/[slug].tsx': '/kategori/atasan',
  'katalog/[slug].tsx': '/katalog/pilihan', 'paket/index.tsx': '/paket', 'paket/[slug].tsx': '/paket/paket-hemat', 'halaman/[slug].tsx': '/halaman/cara-order',
  'keranjang.tsx': '/keranjang', 'checkout.tsx': '/checkout',
}
const NEVER_CACHED = ['/keranjang', '/checkout']

beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  store = await readyStore(admin, 10)
  order = await store.order(1)
  await make('categories', { name: 'Atasan' })
  await make('catalogs', { name: 'Pilihan', slug: '', kind: 'manual', match: 'all', conditions: [], productIds: [store.product.id] })
  await make('bundles', { name: 'Paket Hemat', slug: '', description: '', image: null, visibility: 'public', priceType: 'cut', priceValue: 1_000, groups: [{ name: 'Barang', optional: 'no', products: [store.product.code] }] })
  await make('pages', { title: 'Cara Order', slug: '', body: 'Isi.', visibility: 'public' })
  await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), reviews: true })
  await call(`/api/shopkit/invoice/${order.number}/review`, { method: 'PUT', body: { secret: order.secret, product: store.product.code, rating: 5 } })
})

describe('tracking', () => {
  it('TC-17: leaves nothing on a page without ids, whatever the mode', async () => {
    await save({ meta: '', tiktok: '', google: '', mode: 'direct' })
    for (const path of Object.values(TAGGED)) {
      const page = await get(path)
      expect([path, page.status]).toEqual([path, 200])
      expect(page.text, path).not.toMatch(TRACE)
      expect(page.text, path).not.toMatch(FOREIGN)
    }
  })

  it('TC-17: refuses a malformed id with its message, and saves nothing then', async () => {
    const errors = async (input: Record<string, unknown>) => { const r = await send('tracking', 'PUT', { ...IDS, ...input }); expect(r.status).toBe(422); return (await r.json<{ errors: Record<string, string> }>()).errors }
    for (const meta of ['12345', '123456789012345678901', 'abc1234', '<script>', '12 34567']) expect(await errors({ meta })).toEqual({ meta: 'Facebook Pixel ID hanya angka, 6 sampai 20 digit.' })
    for (const tiktok of ['c4a1b2c3d4e5f6g7h8j0', 'C4A1', 'C4A1B2C3D4"><script>']) expect(await errors({ tiktok })).toEqual({ tiktok: 'Tiktok Pixel ID hanya huruf besar dan angka, 10 sampai 32 karakter.' })
    for (const google of ['UA-123-1', 'G-', 'g-abc123', 'GTM-ABC123', 'G-ABC"><script>']) expect(await errors({ google })).toEqual({ google: 'Gunakan ID berformat G-XXXXXXXXXX.' })
    expect(Object.keys(await errors({ meta: 1, mode: 'x' })).sort()).toEqual(['meta', 'mode'])
    expect(await (await send('tracking')).json()).toEqual({ meta: '', tiktok: '', google: '', mode: 'ask' })
    expect(await save({ meta: ' 123456789012345 ' })).toEqual(IDS) // pasted with spaces
  })

  it('TC-18: the same HTML with and without cookies, still publicly cached, and no foreign host in it', async () => {
    await save({})
    for (const path of Object.values(TAGGED)) {
      const [page, visited] = [await get(path), await get(path, '_fbp=1; _ga=2; other=3')]
      expect(page.config, path).toEqual(path === '/checkout' ? { ...IDS, place: 'apart' } : IDS)
      expect(visited.text, path).toBe(page.text)
      expect(page.text, path).not.toMatch(FOREIGN)
      expect(page.text, path).toContain('Pengaturan privasi')
      expect([path, page.cache]).toEqual([path, NEVER_CACHED.includes(path) ? 'no-store' : 'public, max-age=60, stale-while-revalidate=300'])
    }
  })

  it('Checkout runs its tags in an empty page, which is not there without ids', async () => {
    expect((await call(TAG_FRAME)).status).toBe(404)
    await save({})
    const page = await get(`${TAG_FRAME}?utm_source=ig`)
    expect([page.status, page.config, page.cache]).toEqual([200, { ...IDS, place: 'frame' }, 'public, max-age=60, stale-while-revalidate=300'])
    expect(page.text).toMatch(/<body><script id="shopkit-tracking"/)
    expect(page.text).not.toMatch(/<main|<form|<input|<button|<a /)
  })

  it('TC-18: a changed id is on the next page, and only the services in use are named', async () => {
    await save({})
    expect((await get('/')).config).toEqual(IDS)
    await save({ meta: '', tiktok: '' })
    expect((await get('/')).config).toEqual({ meta: '', tiktok: '', google: 'G-ABC123DEF4', mode: 'ask' })
    expect([trackingNames(IDS), trackingNames({ ...IDS, tiktok: '' }), trackingNames({ ...IDS, meta: '', google: '' })])
      .toEqual(['Facebook Pixel, Tiktok Pixel, dan Google Analytics', 'Facebook Pixel dan Google Analytics', 'Tiktok Pixel'])
  })

  it('TC-19: never on a page of one buyer, and those tell the next page only the store\'s name', async () => {
    await save({ mode: 'direct' })
    const { token } = await (await call('/api/shopkit/checkout/abandoned', { method: 'POST', body: { email: 'budi@example.com', name: 'Budi', phone: '', lines: [{ code: store.product.code, combo: [], qty: 1 }] } })).json<{ token: string }>()
    const signup = await call('/api/shopkit/account/signup', { method: 'POST', body: { name: 'Rina Wati', email: 'rina@example.com', password: 'rahasia-rina-1', phone: '' } })
    const cookie = signup.headers.get('Set-Cookie')?.split(';')[0]
    expect((await send('reseller-form', 'PUT', { ...await (await send('reseller-form')).json<object>(), enabled: true })).status).toBe(200)
    const pages = [`/invoice/${order.number}?s=${order.secret}`, `/invoice/${order.number}?s=wrong`, '/akun', '/akun/masuk?next=/checkout', '/akun/daftar', '/akun/lupa-password', '/akun/reset?t=rahasia', '/konfirmasi',
      `/checkout/pulihkan/${token}`, '/checkout/pulihkan/salah', `/checkout/new?p[0][id]=${store.product.code}&d=RAHASIA`, '/daftar-reseller', '/produk/tidak-ada', '/po/tidak-ada']
    for (const path of pages) {
      const page = await get(path, path === '/akun' ? cookie : undefined)
      expect([path, page.status]).toEqual([path, /wrong|salah|tidak-ada/.test(path) ? 404 : 200])
      expect(page.text, path).toContain('<main') // the store's own page, not a redirect or an error
      expect(page.text, path).not.toMatch(TRACE)
      expect([path, page.referrer]).toEqual([path, 'strict-origin'])
    }
    for (const path of ['/admin', '/admin/order/list', '/login']) expect((await get(path, admin)).text, path).not.toMatch(TRACE)
  })

  it('TC-19: a page gets tags only by saying so, and only the listed ones do', () => {
    const files = import.meta.glob<string>(['./routes/public/**/*.tsx'], { query: '?raw', import: 'default', eager: true })
    const lists = { productList: ['produk/index.tsx', 'kategori/[slug].tsx'], catalogPage: ['katalog/[slug].tsx'] }
    const tagged = Object.entries(files).filter(([, source]) => /\btags: |\btagFrame\b/.test(source) || Object.keys(lists).some((name) => source.includes(`${name}(`))).map(([path]) => path.replace('./routes/public/', ''))
    expect(tagged.sort()).toEqual([...Object.keys(TAGGED), 'checkout/pelacakan.tsx'].sort())
  })

  it('a refusal holds in both modes; a choice lasts 180 days', () => {
    expect([mayTrack(null, 'ask'), mayTrack(null, 'direct'), mayTrack('no', 'ask'), mayTrack('no', 'direct'), mayTrack('yes', 'ask')]).toEqual([false, true, false, false, true])
    const day = 86_400_000, stored = choiceText('no', 1_000)
    expect([readChoice(stored, 1_000 + 179 * day), readChoice(stored, 1_000 + 180 * day), readChoice(null, 1), readChoice('{', 1), readChoice('{"choice":"maybe","at":1}', 2)]).toEqual(['no', null, null, null, null])
  })
})
