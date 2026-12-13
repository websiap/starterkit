import { beforeEach, describe, expect, it } from 'vitest'
import type { Category, Product, ProductInput } from './contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

function product(name: string, price: number, extra: Partial<ProductInput> = {}): ProductInput {
  return {
    name, description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: false, allowBackorder: false,
    length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
    seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: null }], stockRules: [], weightRules: [{ opts: [], grams: 100 }], ...extra,
  }
}
const create = async (input: ProductInput) => {
  const response = await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: input })
  expect(response.status).toBe(201)
  return response.json<Product>()
}
const page = async (path: string) => {
  const response = await call(path)
  return { status: response.status, html: await response.text(), response }
}
/** Product names in the order the page lists them (cards carry `data-product`). */
const listed = (html: string) => [...html.matchAll(/data-product="([^"]+)"/g)].map((m) => m[1])

describe('storefront', () => {
  it('lists public products only, newest first, sorted by price, searched, and by category', async () => {
    const category = await (await call('/api/admin/shopkit/categories', { method: 'POST', cookie: admin, body: { name: 'Kaos Polos' } })).json<Category>()
    await create(product('Kaos Hitam', 85_000, { categoryId: category.id }))
    await create(product('Topi', 40_000))
    await create(product('Kemeja Rahasia', 150_000, { visibility: 'hidden' }))
    await create(product('Hadiah Lewat Link', 10_000, { visibility: 'link' }))
    await create(product('Jaket', 250_000, { trackStock: true, stockRules: [{ opts: [], sku: '', stock: 0 }] }))

    expect(listed((await page('/produk')).html)).toEqual(['jaket', 'topi', 'kaos-hitam'])
    expect(listed((await page('/produk?urut=termurah')).html)).toEqual(['topi', 'kaos-hitam', 'jaket'])
    expect(listed((await page('/produk?urut=termahal')).html)).toEqual(['jaket', 'kaos-hitam', 'topi'])
    expect(listed((await page('/produk?q=kaos')).html)).toEqual(['kaos-hitam'])
    const byCategory = await page('/kategori/kaos-polos')
    expect(listed(byCategory.html)).toEqual(['kaos-hitam'])
    expect(byCategory.html).toContain('Kaos Polos')
    expect((await page('/kategori/tidak-ada')).status).toBe(404)
    const home = await page('/')
    expect(home.status).toBe(200)
    expect(listed(home.html)).toEqual(['jaket', 'topi', 'kaos-hitam'])
    expect((await page('/produk')).html).toMatch(/data-product="jaket"[\s\S]*?Habis/)
  })

  it('hides sold-out products from lists when the store says so', async () => {
    await create(product('Topi', 40_000))
    await create(product('Jaket', 250_000, { trackStock: true, stockRules: [{ opts: [], sku: '', stock: 0 }] }))
    const general = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<Record<string, unknown>>()
    expect((await call('/api/admin/shopkit/general', { method: 'PUT', cookie: admin, body: { ...general, outOfStock: 'hide' } })).status).toBe(200)
    expect(listed((await page('/produk')).html)).toEqual(['topi'])
    expect((await page('/produk/jaket')).status).toBe(200)
  })

  it('shows a product page with its picker data, and keeps hidden products away', async () => {
    await create(product('Kaos', 85_000, {
      description: '**Bahan** katun.\n\n<script>alert(1)</script>', varyPrice: true, trackStock: true, varyStock: true,
      groups: [{ name: 'Ukuran', options: [{ ref: 1, name: 'M' }, { ref: 2, name: 'L' }] }],
      priceRules: [{ opts: [2], minQty: 1, price: 90_000, compareAt: 120_000, cost: 50_000 }, { opts: [null], minQty: 1, price: 85_000, compareAt: null, cost: 50_000 }],
      stockRules: [{ opts: [1], sku: 'K-M', stock: 3 }, { opts: [2], sku: 'K-L', stock: 0 }], weightRules: [{ opts: [null], grams: 200 }],
    }))
    const { status, html } = await page('/produk/kaos')
    expect(status).toBe(200)
    expect(html).toContain('<strong>Bahan</strong> katun.')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('Rp85.000 – Rp90.000')
    const data = JSON.parse(html.match(/<script id="shopkit-data" type="application\/json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, '<'))
    expect(data.product).toMatchObject({ slug: 'kaos', stock: [{ opts: [1], stock: 3 }, { opts: [2], stock: 0 }] })
    expect(JSON.stringify(data)).not.toMatch(/cost|K-M|50000/)

    await create(product('Rahasia', 1_000, { visibility: 'hidden' }))
    await create(product('Lewat Link', 1_000, { visibility: 'link' }))
    expect((await page('/produk/rahasia')).status).toBe(404)
    const link = await page('/produk/lewat-link')
    expect(link.status).toBe(200)
    expect(link.html).toContain('<meta name="robots" content="noindex"')
    const old = await call('/product/kaos')
    expect(old.status).toBe(301)
    expect(old.headers.get('Location')).toBe('/produk/kaos')
  })

  it('shows a catalog’s public products in the catalog’s order', async () => {
    const a = await create(product('Topi', 40_000))
    const b = await create(product('Kaos', 85_000))
    const c = await create(product('Rahasia', 1_000, { visibility: 'hidden' }))
    expect((await call('/api/admin/shopkit/catalogs', { method: 'POST', cookie: admin, body: { name: 'Pilihan', slug: '', kind: 'manual', match: 'all', conditions: [], productIds: [b.id, c.id, a.id] } })).status).toBe(201)
    const catalog = await page('/katalog/pilihan')
    expect(listed(catalog.html)).toEqual(['kaos', 'topi'])
    expect(catalog.html).toContain('Pilihan')
    expect(listed((await page('/')).html).slice(0, 2)).toEqual(['kaos', 'topi'])
  })
})
