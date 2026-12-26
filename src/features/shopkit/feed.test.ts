import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Product, ProductInput } from './contract'
import { FEED_LIMIT, LEFT_OUT, offerOf, verificationCode, type FeedReport, type FeedSettings } from './feed'
import { FEED_TTL, feedFile, feedSettings } from './feeds'
import { rupiah } from './format'
import type { OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { inMain } from './po.sample'
import { startChoice, type StoreProduct } from './picker'
import { itemId, type TrackedPurchase } from './tracking'

const API = '/api/admin/shopkit'
const ORIGIN = 'http://example.com'
const image = (n: number) => `m-${String(n).padStart(32, '0')}.webp`
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const send = async <T>(path: string, method: string, body: unknown) => {
  const response = await call(`${API}/${path}`, { method, cookie: admin, body })
  expect(response.ok, `${method} ${path} ${response.status} ${response.ok ? '' : await response.clone().text()}`).toBe(true)
  return response.json<T>()
}
const product = (name: string, extra: Partial<ProductInput> = {}) => send<Product>('products', 'POST', productInput(5, { name, images: [image(1)], ...extra }))
const turnOn = () => send<FeedSettings>('feed', 'PUT', { on: true, verification: '' })
const report = async () => (await call(`${API}/feed`, { cookie: admin })).json<FeedSettings & FeedReport>()
const general = async (patch: Record<string, unknown>) => send('general', 'PUT', { ...await (await call(`${API}/general`, { cookie: admin })).json<object>(), ...patch })
const open = (token: string) => call(`/feed/${token}.xml`, { headers: { 'Content-Type': 'text/html' } })
const plain = (xml: string) => xml.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[name]!)

type Item = Record<string, string>
/** Every item by its `g:` fields; `text` is the whole file. */
async function read(): Promise<{ text: string; items: Item[] }> {
  const response = await open((await inMain((sql) => feedSettings(sql))).token)
  expect(response.status).toBe(200)
  const text = await response.text()
  return { text, items: [...text.matchAll(/<item>(.*?)<\/item>/gs)].map((item) => {
    const fields: Item = {}
    for (const [, key, value] of item[1]!.matchAll(/<g:(\w+)>(.*?)<\/g:\1>/gs)) fields[key!] = key! in fields ? `${fields[key!]} ${plain(value!)}` : plain(value!)
    return fields
  }) }
}
const names = async () => (await read()).items.map((i) => i.title)

/** Ukuran and Warna; L has no price, and M Hitam its own. */
const shirt = (extra: Partial<ProductInput> = {}): Partial<ProductInput> => ({
  groups: [{ name: 'Ukuran', options: [{ ref: 2, name: 'M' }, { ref: 3, name: 'L' }] }, { name: 'Warna', options: [{ ref: 5, name: 'Hitam' }, { ref: 7, name: 'Putih' }] }],
  varyPrice: true, varyStock: true, minQty: 3, wholesale: true, description: 'Katun *combed* 30s, uk. 38-42.\n\n- Adem & <ringan>', images: [image(1), image(2), image(3)],
  priceRules: [
    { opts: [2, 5], minQty: 1, price: 60_000, compareAt: 75_000, cost: 31_337 }, { opts: [2, 5], minQty: 3, price: 55_000, compareAt: 75_000, cost: 31_337 },
    { opts: [2, 7], minQty: 1, price: 50_000, compareAt: null, cost: 31_337 },
  ],
  weightRules: [{ opts: [null, null], grams: 200 }],
  stockRules: [{ opts: [2, 5], sku: 'SKU-RAHASIA', stock: 4_321 }, { opts: [null, null], sku: '', stock: 2 }], ...extra,
})

describe('the address (TC-22)', () => {
  it('answers 404 when off or wrong, before any product is read, and moves with Buat alamat baru', async () => {
    await product('Kaos')
    expect(await report()).toMatchObject({ on: false, token: '', items: 1 })
    const { token } = await turnOn()
    expect(token).toMatch(/^[0-9a-f]{32}$/)
    const response = await open(token)
    expect([response.status, response.headers.get('Content-Type'), response.headers.get('Cache-Control'), response.headers.get('X-Robots-Tag')]).toEqual([200, 'application/xml; charset=utf-8', 'no-store', 'noindex'])
    for (const wrong of ['0'.repeat(32), token.slice(1), token.toUpperCase() + 'A', '']) expect((await open(wrong)).status).toBe(404)
    expect((await call(`/feed/${token}`)).status).toBe(404)

    const next = await send<FeedSettings>('feed/token', 'POST', {})
    expect(next).toMatchObject({ on: true, token: expect.not.stringMatching(token) })
    expect([(await open(token)).status, (await open(next.token)).status]).toEqual([404, 200])

    // Off keeps the address for later.
    expect(await send('feed', 'PUT', { on: false, verification: '' })).toEqual({ on: false, token: next.token, verification: '' })
    expect((await open(next.token)).status).toBe(404)
    expect(await inMain((sql) => {
      let read = 0
      const exec = sql.exec
      sql.exec = function (query: string, ...values: SqlStorageValue[]) { if (query.includes('shopkit_')) read++; return exec.call(sql, query, ...values) } as typeof sql.exec
      try { return [feedFile(sql, next.token, 'https://lain.example'), feedFile(sql, '', 'https://lain.example'), read] } finally { sql.exec = exec }
    })).toEqual([null, null, 0])
  })

  it('is nowhere on the public store or in the public settings', async () => {
    await product('Kaos')
    const { token } = await turnOn()
    for (const path of ['/', '/produk', '/produk/kaos', '/sitemap.xml', '/robots.txt', '/api/settings']) expect(await (await call(path)).text()).not.toContain(token)
    expect(await (await call('/api/admin/settings', { cookie: admin })).text()).not.toContain(token)
  })
})

describe('items', () => {
  it('one per priced combination, with nothing of the store\'s own (TC-23)', async () => {
    const category = await send<{ id: number }>('categories', 'POST', { name: 'Atasan & Kemeja' })
    const group = await send<{ id: number }>('resellers', 'POST', { name: 'Agen', notes: '' })
    const kaos = await product('Kaos "Polos"', shirt({ categoryId: category.id, tags: ['tag-internal'], resellerRules: [{ groupId: group.id, opts: [null, null], minQty: 1, price: 44_444 }] }))
    await turnOn()
    const { text, items } = await read()
    const shared = {
      description: 'Katun combed 30s, uk. 38-42. Adem & <ringan>', image_link: `${ORIGIN}/media/${image(1)}`, additional_image_link: `${ORIGIN}/media/${image(2)} ${ORIGIN}/media/${image(3)}`,
      product_type: 'Atasan & Kemeja', condition: 'new', identifier_exists: 'no', item_group_id: kaos.code, size: 'M',
    }
    expect(items).toEqual([
      { id: `${kaos.code}-2-5`, title: 'Kaos "Polos" · M, Hitam', link: `${ORIGIN}/produk/kaos-polos?v=0:2,1:5`, price: '225000 IDR', sale_price: '165000 IDR', availability: 'in_stock', color: 'Hitam', ...shared },
      { id: `${kaos.code}-2-7`, title: 'Kaos "Polos" · M, Putih', link: `${ORIGIN}/produk/kaos-polos?v=0:2,1:7`, price: '150000 IDR', availability: 'out_of_stock', color: 'Putih', ...shared },
    ])
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">')).toBe(true)
    expect(text).not.toMatch(/31337|44444|4321|RAHASIA|tag-internal/)
  })

  it('a title keeps its variation within 150 characters, and characters XML lacks are left out', async () => {
    await product('Panjang '.repeat(24).trim(), { groups: [{ name: 'Model', options: [{ ref: 1, name: 'Lengan Panjang' }] }], priceRules: [{ opts: [null], minQty: 1, price: 1_000, compareAt: null, cost: null }], stockRules: [{ opts: [null], sku: '', stock: 1 }], weightRules: [{ opts: [null], grams: 1 }], description: 'a\u0001b' })
    await turnOn()
    const [item] = (await read()).items
    expect(item!.title!.length).toBeLessThanOrEqual(150)
    expect(item!.title).toMatch(/ · Lengan Panjang$/)
    expect([item!.description, item!.item_group_id !== undefined, item!.color, item!.size]).toEqual(['ab', true, undefined, undefined])
  })

  it('availability (TC-25)', async () => {
    const base = { priceRules: [{ opts: [], minQty: 1, price: 10, compareAt: null }], trackStock: true, allowBackorder: false, minQty: 1, preorder: null }
    const at = (stock: number, extra: object = {}) => offerOf({ ...base, stock: [{ opts: [], stock }], ...extra }, [])!.availability
    expect([at(1), at(0), at(0, { trackStock: false }), at(0, { allowBackorder: true }), at(2, { minQty: 3 }), at(3, { minQty: 3 })]).toEqual(['in_stock', 'out_of_stock', 'in_stock', 'in_stock', 'out_of_stock', 'in_stock'])
    const preorder = { date: '2030-01-05' }
    expect([at(1, { preorder }), at(0, { preorder })]).toEqual(['preorder', 'out_of_stock'])

    await general({ preorder: true, timezone: 'Asia/Jayapura' })
    await product('Nanti', { preorder: { date: '2030-01-05' } })
    await product('Habis', { stockRules: [{ opts: [], sku: '', stock: 0 }] })
    await turnOn()
    expect((await read()).items.map((i) => [i.title, i.availability, i.availability_date])).toEqual([['Habis', 'out_of_stock', undefined], ['Nanti', 'preorder', '2030-01-05T00:00+0900']])
    await general({ outOfStock: 'hide' })
    expect(await names()).toEqual(['Nanti'])
    await general({ preorder: false })
    expect((await read()).items.map((i) => [i.title, i.availability])).toEqual([['Nanti', 'in_stock']])
  })
})

it('what is left out is counted with its reason (TC-24)', async () => {
  await general({ preorder: true, outOfStock: 'hide' })
  const kaos = await product('Kaos')
  await product('Tersembunyi', { visibility: 'hidden' })
  await product('Lewat Link', { visibility: 'link' })
  await product('Bukan untuk Google', { seoHidden: true })
  await product('Ebook', { digital: true, digitalFiles: [{ kind: 'link', name: 'Unduh', url: 'https://contoh.example/x' }], trackStock: false })
  await product('Gratis', { priceRules: [{ opts: [], minQty: 1, price: 0, compareAt: null, cost: null }] })
  await product('Tanpa Gambar', { images: [] })
  await product('PO Lama Proses', { preorder: { days: 14 } })
  await product('PO Lewat', { preorder: { date: '2020-01-01' } })
  await product('Habis', { stockRules: [{ opts: [], sku: '', stock: 0 }] })
  const old = await product('Lama')
  await inMain((sql) => { sql.exec("UPDATE shopkit_products SET archived_at = 1, visibility = 'hidden' WHERE code = ?", old.code) })
  await send('bundles', 'POST', { name: 'Paket Hemat', slug: '', description: '', image: null, visibility: 'public', priceType: 'cut', priceValue: 1_000, groups: [{ name: 'Barang', optional: 'no', products: [kaos.code] }] })
  await turnOn()
  expect(await names()).toEqual(['Kaos'])
  const { left, items, more } = await report()
  expect([items, more]).toEqual([1, false])
  expect(Object.fromEntries(left.map((l) => [l.reason, l.products.map((p) => p.name)]))).toEqual({
    archived: ['Lama'], hidden: ['Tersembunyi'], link: ['Lewat Link'], noindex: ['Bukan untuk Google'], digital: ['Ebook'], price: ['Gratis'], image: ['Tanpa Gambar'],
    preorder: ['PO Lewat', 'PO Lama Proses'], soldout: ['Habis'], bundle: ['Paket Hemat'],
  })
  expect(left.map((l) => l.reason).sort()).toEqual(Object.keys(LEFT_OUT).sort())
})

describe('the feed and the store say the same (TC-26)', () => {
  const page = async (link: string) => {
    const text = await (await call(link.replace(ORIGIN, ''))).text()
    const json = (id: string) => JSON.parse(new RegExp(`<script[^>]*${id}[^>]*>(.*?)</script>`, 's').exec(text)![1]!) as unknown
    return { text, offer: (json('application/ld\\+json') as { offers: { price: number; availability: string } }).offers, data: json('shopkit-data') as { product: StoreProduct; chosen: number[] } }
  }
  it('the page at each link has the item\'s price, availability, and id', async () => {
    await product('Kaos', shirt())
    await product('Topi')
    await product('Satu Pilihan', { groups: [{ name: 'Ukuran', options: [{ ref: 4, name: 'Semua' }] }], weightRules: [{ opts: [null], grams: 1 }], priceRules: [{ opts: [null], minQty: 1, price: 20_000, compareAt: 30_000, cost: null }], stockRules: [{ opts: [null], sku: '', stock: 1 }] })
    await turnOn()
    const { items } = await read()
    expect(items).toHaveLength(4)
    for (const item of items) {
      const { text, offer, data } = await page(item.link!)
      const price = Number.parseInt(item.sale_price ?? item.price!, 10)
      const visible = text.replace(/<script.*?<\/script>/gs, '')
      expect([item.id, offer.price, visible.includes(rupiah(price)), !item.sale_price || visible.includes('line-through')]).toEqual([item.id, price, true, true])
      expect(offer.availability).toBe({ in_stock: 'https://schema.org/InStock', out_of_stock: 'https://schema.org/OutOfStock' }[item.availability!])
      // The buy box starts from `chosen`, and names what it shows with the same function (ProductBuy.tsx).
      expect(itemId(data.product.code, data.chosen)).toBe(item.id)
    }
    const { offer, data } = await page('/produk/kaos')
    expect([offer, data.chosen]).toEqual([expect.objectContaining({ '@type': 'AggregateOffer' }), [null, null]])
  })

  it('a purchase is sent under the feed\'s id', async () => {
    const { courier, product: sold } = await readyStore(admin, 10, { ...shirt({ minQty: 1 }), images: [image(1)] })
    await turnOn()
    await send('tracking', 'PUT', { meta: '123456789012345', tiktok: '', google: '', mode: 'direct' })
    const placed = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.9', body: { ...BUYER, lines: [{ code: sold.code, combo: [2, 5], qty: 1 }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: 70_000 } })
    expect(placed.status).toBe(201)
    const { number, secret } = await placed.json<OrderCreated>()
    await send(`orders/${number}/payment`, 'POST', { action: 'paid' })
    const { purchase } = await (await call(`/api/shopkit/invoice/${number}/purchase`, { method: 'POST', body: { secret } })).json<{ purchase: TrackedPurchase }>()
    expect((await read()).items.map((i) => i.id)).toContain(purchase.items[0]!.id)
    expect(purchase.items[0]!.id).toBe(`${sold.code}-2-5`)
  })

  it('an address with an unknown combination opens the plain page', () => {
    const groups = [{ name: 'A', options: [{ ref: 1, name: 'x' }] }, { name: 'B', options: [{ ref: 1, name: 'y' }, { ref: 2, name: 'z' }] }]
    expect(['0:1,1:2', '0:1,1:9', '0:1', '1:2', 'abc', ''].map((v) => startChoice(groups, v))).toEqual([[1, 2], ...Array.from({ length: 5 }, () => [1, null])])
    expect(startChoice([], '0:1')).toEqual([])
  })
})

it('an order does not rebuild it; a product or settings change does; an hour ends it (TC-27)', async () => {
  const { order, product: kaos } = await readyStore(admin, 1, { images: [image(1)] })
  const { token } = await turnOn()
  const file = (now?: number) => inMain((sql) => feedFile(sql, token, ORIGIN, now)!)
  const first = await file()
  const placed = await order(1)
  await send(`orders/${placed.number}/payment`, 'POST', { action: 'paid' })
  expect(await inMain((sql) => feedFile(sql, token, ORIGIN) === feedFile(sql, token, ORIGIN))).toBe(true)
  expect(await file()).toEqual(first)
  expect(new TextDecoder().decode(await file(Date.now() + FEED_TTL))).toContain('out_of_stock')
  await send(`products/${kaos.code}`, 'PUT', productInput(1, { name: 'Kaos Baru', slug: kaos.slug, images: [image(1)] }))
  expect(await names()).toEqual(['Kaos Baru'])
})

it('stops at the limit, and says so', async () => {
  const options = (n: number) => Array.from({ length: n }, (_, i) => ({ ref: i + 1, name: `P${i + 1}` }))
  await product('Lama')
  await product('Banyak', { groups: [{ name: 'A', options: options(50) }, { name: 'B', options: options(41) }], priceRules: [{ opts: [null, null], minQty: 1, price: 1_000, compareAt: null, cost: null }], stockRules: [{ opts: [null, null], sku: '', stock: 9 }], weightRules: [{ opts: [null, null], grams: 1 }] })
  await turnOn()
  expect(await report()).toMatchObject({ items: FEED_LIMIT, more: true })
})

it('the verification code: from Google\'s tag or alone, on the home page only', async () => {
  const code = 'abcDEF_123-456789012345678901234567890123456'
  expect([verificationCode(` ${code} `), verificationCode(`<meta name="google-site-verification" content="${code}" />`)]).toEqual([code, code])
  expect(await send('feed', 'PUT', { on: false, verification: `<meta name="google-site-verification" content="${code}" />` })).toEqual({ on: false, token: '', verification: code })
  expect(await (await call('/')).text()).toContain(`<meta name="google-site-verification" content="${code}"/>`)
  expect(await (await call('/produk')).text()).not.toContain(code)
  const wrong = await call(`${API}/feed`, { method: 'PUT', cookie: admin, body: { on: true, verification: '"><script>' } })
  expect([wrong.status, await wrong.json()]).toEqual([422, { errors: { verification: expect.any(String) } }])
  expect(await report()).toMatchObject({ on: false, verification: code })
})
