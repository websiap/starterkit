import { beforeEach, describe, expect, it } from 'vitest'
import { storefrontCacheOf } from './cache'
import type { GeneralSettings } from './contract'
import type { OrderCreated } from './order'
import { readyStore } from './order.sample'
import { BUYER } from './order.sample'
import { inMain, restored } from './po.sample'
import { choiceText, countsNow, itemId, mayTrack, PURCHASE_AGE, readChoice, TAG_FRAME, THANKS, trackingNames, type PageTracking, type TrackedPurchase, type Tracking } from './tracking'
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
  'keranjang.tsx': '/keranjang', 'checkout.tsx': '/checkout', 'terima-kasih.tsx': THANKS,
}
const NEVER_CACHED = ['/keranjang', '/checkout', THANKS]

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

describe('counting a purchase (TC-20)', () => {
  const act = async (number: string, body: unknown) => expect((await send(`orders/${number}/payment`, 'POST', body)).status).toBe(200)
  const claim = (o: { number: string; secret: string }) => call(`/api/shopkit/invoice/${o.number}/purchase`, { method: 'POST', body: { secret: o.secret } })
  const count = async (o: { number: string; secret: string }) => { const r = await claim(o); expect(r.status).toBe(200); return (await r.json<{ purchase: TrackedPurchase | null }>()).purchase }
  const mode = async (o: { number: string; secret: string }) => (await (await call(`/api/shopkit/invoice/${o.number}?s=${o.secret}`)).json<{ count: string | null }>()).count
  const set = (column: string, value: number | string | null, number: string) => inMain((sql) => { sql.exec(`UPDATE shopkit_orders SET ${column} = ? WHERE number = ?`, value, number) })

  it('once, when it is paid: the first answer says what to send, and nothing about whose order it is', async () => {
    await save({})
    expect([await mode(order), await count(order)]).toEqual([null, null]) // unpaid
    await act(order.number, { action: 'paid' })
    expect(await mode(order)).toBe('ask')
    const total = await inMain((sql) => sql.exec<{ total: number }>('SELECT total FROM shopkit_orders WHERE number = ?', order.number).one().total)
    const purchase = await count(order)
    expect(purchase).toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), value: total, items: [{ id: store.product.code, name: 'Kaos', quantity: 1, price: 50_000 }] })
    expect(JSON.stringify(purchase)).not.toMatch(new RegExp([order.number, order.secret, ...Object.values(BUYER).filter((v) => typeof v === 'string' && v)].join('|')))
    expect([await count(order), await mode(order)]).toEqual([null, null])
    // Neither a refund nor being paid again counts it a second time.
    await act(order.number, { action: 'refund', mode: 'total', reason: 'Batal' })
    expect(await count(order)).toBeNull()
  })

  it('once, also when two browsers ask at the same time', async () => {
    await save({ mode: 'direct' })
    await act(order.number, { action: 'paid' })
    const answers = await Promise.all([1, 2, 3, 4].map(() => count(order)))
    expect(answers.filter(Boolean)).toHaveLength(1)
  })

  it('at Bisa Dikonfirmasi, Terbayar, and Bayar di Tempat, and at no other status', async () => {
    await save({})
    for (const [status, counts] of [['confirmable', true], ['paid', true], ['cod', true], ['unpaid', false], ['awaiting_shipping_cost', false], ['processing', false], ['rejected', false], ['cancelled', false], ['expired', false], ['refunded', false], ['refund_requested', false]] as const) {
      await set('payment_status', status, order.number); await set('tracked_at', null, order.number)
      expect([status, !!await count(order)]).toEqual([status, counts])
    }
    await set('payment_status', 'cod', order.number); await set('tracked_at', null, order.number); await set('total', null, order.number)
    expect(await count(order)).toBeNull() // its shipping is still to be filled in
  })

  it('not with a wrong secret or number, an old order, one from staff, or without ids', async () => {
    await save({})
    await act(order.number, { action: 'paid' })
    for (const wrong of [{ ...order, secret: 'x' }, { ...order, secret: '' }, { ...order, number: 'TB-9' }]) expect((await claim(wrong)).status).toBe(404)
    await save({ meta: '', tiktok: '', google: '' })
    expect([await mode(order), await count(order)]).toEqual([null, null])
    await save({})
    const made = await inMain((sql) => sql.exec<{ at: number }>('SELECT created_at AS at FROM shopkit_orders WHERE number = ?', order.number).one().at)
    await set('created_at', made - PURCHASE_AGE - 60_000, order.number)
    expect(await count(order)).toBeNull()
    await set('created_at', made, order.number)
    expect(await count(order)).not.toBeNull() // none of those marked it

    // Duplikat makes a draft; Tetapkan Order makes it an order of the staff's.
    const draft = await (await send(`orders/${order.number}/duplicate`, 'POST', {})).json<{ number: string }>()
    const final = await send(`drafts/${draft.number}/finalize`, 'POST', { email: '', phone: '0813 2222 1111', reduceStock: false })
    expect([final.status, final.ok ? '' : await final.clone().text()]).toEqual([201, ''])
    const { number } = await final.json<{ number: string }>()
    const secret = await inMain((sql) => sql.exec<{ secret: string }>('SELECT secret FROM shopkit_orders WHERE number = ?', number).one().secret)
    await act(number, { action: 'paid' })
    expect([await mode({ number, secret }), await count({ number, secret })]).toEqual([null, null])
  })

  it('staff who open the invoice do not count it; the page itself carries no ids', async () => {
    await save({})
    await act(order.number, { action: 'paid' })
    const page = async (cookie?: string) => (await get(`/invoice/${order.number}?s=${order.secret}`, cookie)).text
    expect(await page()).toContain('"count":"ask"')
    expect(await page(admin)).toContain('"count":null')
    expect(await page()).not.toMatch(TRACE)
  })

  it('stays counted in a restored backup, and is not a storefront change', async () => {
    await save({})
    await act(order.number, { action: 'paid' })
    await get('/')
    const before = await inMain(storefrontCacheOf)
    await count(order)
    expect(await inMain((sql) => storefrontCacheOf(sql) === before)).toBe(true)
    const at = (sql: SqlStorage) => sql.exec<{ at: number | null }>('SELECT tracked_at AS at FROM shopkit_orders WHERE number = ?', order.number).one().at
    const kept = await inMain(at)
    expect(kept).toBeGreaterThan(0)
    expect(await restored(at)).toBe(kept)
  })

  it('names items as the product feed will, and /terima-kasih names nobody', async () => {
    expect([itemId('P-7gFhC', []), itemId('P-7gFhC', [2, 5])]).toEqual(['P-7gFhC', 'P-7gFhC-2-5'])
    expect(countsNow({ payment_status: 'paid', total: 1, created_at: 0, tracked_at: 0 }, 1)).toBe(false) // from before this feature
    await save({})
    const page = await get(`${THANKS}?n=${order.number}`)
    expect([page.status, page.config]).toEqual([200, IDS])
    expect(page.text).toContain('Kembali ke pesanan')
    expect(page.text).not.toMatch(new RegExp(`${order.secret}|/invoice/|noindex.*${order.number}`))
  })
})
