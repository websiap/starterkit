import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Category, Product, ProductInput } from './contract'
import { storeCatalog, storeHome, storeList } from './storefront'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const input = (name: string, extra: Partial<ProductInput> = {}): ProductInput => ({
  name, description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: true, allowBackorder: false,
  length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
  seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price: 40_000, compareAt: null, cost: null }],
  stockRules: [{ opts: [], sku: '', stock: 1 }], weightRules: [{ opts: [], grams: 100 }], ...extra,
})
const send = async <T>(path: string, method: string, body: unknown) => {
  const response = await call(`/api/admin/shopkit/${path}`, { method, cookie: admin, body })
  expect(response.ok, `${method} ${path}`).toBe(true)
  return response.json<T>()
}
const html = async (path: string) => (await call(path)).text()
const listed = (page: string) => [...page.matchAll(/data-product="([^"]+)"/g)].map((m) => m[1])
const catalogOf = (ids: number[]) => ({ name: 'Pilihan', slug: 'pilihan', kind: 'manual', match: 'all', conditions: [], productIds: ids })

describe('storefront list cache', () => {
  it('answers a repeated list or catalog without reading products again, but reads every search', async () => {
    const topi = await send<Product>('products', 'POST', input('Topi'))
    await send('catalogs', 'POST', catalogOf([topi.id]))
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_instance, state) => {
      const queries: string[] = []
      const sql = { exec: (query: string, ...values: SqlStorageValue[]) => { queries.push(query); return state.storage.sql.exec(query, ...values) } } as unknown as SqlStorage
      const productReads = (run: () => unknown) => { queries.length = 0; run(); return queries.filter((q) => q.includes('shopkit_products')).length }
      expect(productReads(() => storeList(sql, {}))).toBeGreaterThan(0)
      expect(productReads(() => storeList(sql, { sort: 'terbaru', page: 1 }))).toBe(0)
      expect(productReads(() => storeList(sql, { sort: 'termurah' }))).toBeGreaterThan(0)
      expect(productReads(() => storeCatalog(sql, 'pilihan'))).toBeGreaterThan(0)
      expect(productReads(() => storeCatalog(sql, 'pilihan', 2))).toBe(0)
      storeHome(sql)
      expect(productReads(() => storeHome(sql))).toBe(0)
      expect(productReads(() => storeList(sql, { q: 'topi' }))).toBeGreaterThan(0)
      expect(productReads(() => storeList(sql, { q: 'topi' }))).toBeGreaterThan(0)
    })
  })

  it('shows changes to products, stock, categories, and catalogs on the next visit', async () => {
    const category = await send<Category>('categories', 'POST', { name: 'Aksesoris' })
    const topi = await send<Product>('products', 'POST', input('Topi', { categoryId: category.id }))
    const { id } = await send<{ id: number }>('catalogs', 'POST', catalogOf([topi.id]))
    const paths = ['/produk', '/kategori/aksesoris', '/katalog/pilihan']
    for (const path of paths) {
      const response = await call(path)
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=60, stale-while-revalidate=300')
      const page = await response.text()
      expect(listed(page)).toEqual(['topi'])
      expect(page).not.toContain('Habis')
    }

    await send(`inventory/${topi.stockRules[0]!.id}`, 'POST', { mode: 'set', qty: 0 })
    for (const path of paths) expect(await html(path)).toContain('Habis')

    const tas = await send<Product>('products', 'POST', input('Tas', { categoryId: category.id }))
    await send(`catalogs/${id}`, 'PUT', catalogOf([tas.id, topi.id]))
    for (const path of paths) expect(listed(await html(path))).toEqual(['tas', 'topi'])

    await send(`products/${topi.code}`, 'PUT', { ...topi, visibility: 'hidden' })
    for (const path of paths) expect(listed(await html(path))).toEqual(['tas'])
  })
})
