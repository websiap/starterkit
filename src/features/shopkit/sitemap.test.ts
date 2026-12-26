import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Category, Product, ProductInput } from './contract'
import { productInput, readyStore } from './order.sample'
import { forgetSitemap } from './sitemap-copy'
import { SITEMAP_TTL, sitemapEntries } from './sitemap'

// The Worker's copy lives across tests in this isolate; each test starts with an empty database.
let admin = ''
beforeEach(async () => { forgetSitemap(); admin = (await bootstrapAdmin()).cookie })

const send = async <T>(path: string, method: string, body: unknown) => {
  const response = await call(`/api/admin/shopkit/${path}`, { method, cookie: admin, body })
  expect(response.ok, `${method} ${path} ${response.status}`).toBe(true)
  return response.json<T>()
}
const product = (name: string, extra: Partial<ProductInput> = {}) => send<Product>('products', 'POST', productInput(5, { name, ...extra }))
const page = (title: string, visibility: string) => send('pages', 'POST', { title, slug: '', body: 'Isi.', visibility })
const catalog = (name: string, productIds: number[]) => send('catalogs', 'POST', { name, slug: '', kind: 'manual', match: 'all', conditions: [], productIds })
const bundle = (name: string, code: string, visibility: string) => send('bundles', 'POST', {
  name, slug: '', description: '', image: null, visibility, priceType: 'cut', priceValue: 1_000, groups: [{ name: 'Barang', optional: 'no', products: [code] }],
})
const setGeneral = async (patch: Record<string, unknown>) => {
  const general = await (await call('/api/admin/shopkit/general', { cookie: admin })).json<Record<string, unknown>>()
  await send('general', 'PUT', { ...general, ...patch })
}
const locs = async () => { forgetSitemap(); return [...(await (await call('/sitemap.xml')).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!.replace('http://example.com', '')) }

describe('/sitemap.xml', () => {
  it('lists exactly the public store', async () => {
    expect(await locs()).toEqual(['/', '/produk'])
    const [shown, empty, hiddenOnly] = await Promise.all(['Atasan', 'Kosong', 'Rahasia'].map((name) => send<Category>('categories', 'POST', { name })))
    const kaos = await product('Kaos', { categoryId: shown!.id })
    const hidden = await product('Tersembunyi', { visibility: 'hidden', categoryId: hiddenOnly!.id })
    await product('Lewat Link', { visibility: 'link' })
    await product('Jauh dari Google', { seoHidden: true })
    await product('Belum Ada Harga', { priceRules: [] }).catch(() => undefined)
    const old = await product('Diarsipkan')
    await catalog('Pilihan', [kaos.id])
    await catalog('Isi Tersembunyi', [hidden.id])
    await page('Cara Order', 'public'); await page('Khusus Agen', 'link'); await page('Konsep', 'hidden')
    await bundle('Paket Hemat', kaos.code, 'public'); await bundle('Paket Rahasia', kaos.code, 'hidden')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => { state.storage.sql.exec("UPDATE shopkit_products SET archived_at = 1, visibility = 'hidden' WHERE code = ?", old.code) })
    await send(`products/${kaos.code}`, 'PUT', { ...productInput(5, { name: 'Kaos', slug: kaos.slug }), categoryId: shown!.id })

    expect(await locs()).toEqual(['/', '/produk', '/paket', '/kategori/atasan', '/katalog/pilihan', '/produk/kaos', '/paket/paket-hemat', '/halaman/cara-order'])
    expect(empty!.slug).toBe('kosong')
    // Every address answers, and none of them asks search engines to stay away.
    for (const path of await locs()) {
      const response = await call(path, { headers: { 'Content-Type': 'text/html' } })
      expect([path, response.status, (await response.text()).includes('content="noindex"')]).toEqual([path, 200, false])
    }
  })

  it('is valid XML with the last change, cached for an hour', async () => {
    await product('Kaos & <Topi> "Merah"')
    forgetSitemap()
    const response = await call('/sitemap.xml')
    expect(response.headers.get('Content-Type')).toBe('application/xml; charset=utf-8')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    const text = await response.text()
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')).toBe(true)
    expect(text.trimEnd().endsWith('</urlset>')).toBe(true)
    const today = new Date().toISOString().slice(0, 10)
    expect(text.replace(/^.*\n.*\n/, '').trimEnd().split('\n').slice(0, -1).every((line) => /^<url><loc>http:\/\/example\.com\/[a-z0-9/-]*<\/loc>(<lastmod>\d{4}-\d\d-\d\d<\/lastmod>)?<\/url>$/.test(line))).toBe(true)
    expect(text).toContain(`<url><loc>http://example.com/produk/kaos-topi-merah</loc><lastmod>${today}</lastmod></url>`)
  })

  it('leaves out sold-out products only while the store hides them', async () => {
    await send('products', 'POST', productInput(0, { name: 'Habis' }))
    expect(await locs()).toContain('/produk/habis')
    await setGeneral({ outOfStock: 'hide' })
    expect(await locs()).not.toContain('/produk/habis')
  })

  it('/robots.txt names it and keeps private pages out', async () => {
    const response = await call('/robots.txt')
    expect(response.headers.get('Content-Type')).toMatch(/^text\/plain/)
    const text = await response.text()
    expect(text.split('\n')).toEqual(['User-agent: *', ...['/admin', '/api/', '/akun', '/checkout', '/invoice/', '/keranjang', '/feed/'].map((p) => `Disallow: ${p}`), '', 'Sitemap: http://example.com/sitemap.xml', ''])
  })
})

describe('sitemap cache', () => {
  /** How many times the product table is read for the sitemap, with the Durable Object's memory as it is. */
  const reads = (now?: number) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => {
    let count = 0
    const real = state.storage.sql, exec = real.exec
    real.exec = function (this: SqlStorage, query: string, ...values: SqlStorageValue[]) { if (query.includes('shopkit_products')) count++; return exec.call(real, query, ...values) } as typeof real.exec
    try { sitemapEntries(real, now) } finally { real.exec = exec }
    return count
  })

  it('an order does not rebuild it; a product, page, or settings change does; an hour ends it', async () => {
    const { order, product: kaos } = await readyStore(admin, 10)
    expect(await reads()).toBeGreaterThan(0)
    expect(await reads()).toBe(0)
    const placed = await order(1)
    for (const [path, body] of [['payment', { action: 'paid' }], ['shipping', { action: 'ship', courier: 'JNE', resi: 'X1', items: null }]] as const) await send(`orders/${placed.number}/${path}`, 'POST', body)
    expect(await reads()).toBe(0)
    expect(await reads(Date.now() + SITEMAP_TTL)).toBeGreaterThan(0)

    await send(`products/${kaos.code}`, 'PUT', productInput(10, { name: 'Kaos', slug: kaos.slug }))
    expect(await reads()).toBeGreaterThan(0)
    await page('Cara Order', 'public')
    expect(await reads()).toBeGreaterThan(0)
    await setGeneral({ outOfStock: 'hide' })
    expect(await reads()).toBeGreaterThan(0)
    expect(await reads()).toBe(0)
  })
})
