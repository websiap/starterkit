import { beforeEach, describe, expect, it } from 'vitest'
import type { Catalog, CatalogSummary } from './catalog'
import type { Category, Product, ProductInput, ProductSummary } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const C = '/api/admin/shopkit/catalogs'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

function product(name: string, price: number, extra: Partial<ProductInput> = {}): ProductInput {
  return {
    name, description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: false, allowBackorder: false,
    length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
    seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: null }], stockRules: [], weightRules: [{ opts: [], grams: 100 }], ...extra,
  }
}
const create = async (input: ProductInput) => (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: input })).json<Product>()
const names = (items: ProductSummary[]) => items.map((p) => p.name)
const get = async (id: number) => (await call(`${C}/${id}`, { cookie: admin })).json<Catalog & { items: ProductSummary[] }>()

describe('catalogs', () => {
  it('keeps a hand-picked list in its order and drops deleted products from it', async () => {
    const kaos = await create(product('Kaos', 85_000))
    const topi = await create(product('Topi', 40_000))
    const response = await call(C, { method: 'POST', cookie: admin, body: { name: 'Pilihan Minggu Ini', kind: 'manual', match: 'all', conditions: [], productIds: [topi.id, kaos.id] } })
    expect(response.status).toBe(201)
    const catalog = await response.json<Catalog>()
    expect(catalog).toMatchObject({ slug: 'pilihan-minggu-ini', kind: 'manual', productIds: [topi.id, kaos.id], products: 2 })
    expect(names((await get(catalog.id)).items)).toEqual(['Topi', 'Kaos'])

    await call(`/api/admin/shopkit/products/${topi.code}`, { method: 'DELETE', cookie: admin })
    expect(await get(catalog.id)).toMatchObject({ productIds: [kaos.id], products: 1 })
    expect((await call(C, { method: 'POST', cookie: admin, body: { name: 'X', kind: 'manual', match: 'all', conditions: [], productIds: [999] } })).status).toBe(422)
  })

  it('follows its conditions as products change, and previews them before saving', async () => {
    const atasan = await (await call('/api/admin/shopkit/categories', { method: 'POST', cookie: admin, body: { name: 'Atasan' } })).json<Category>()
    await create(product('Kaos Polos', 85_000, { categoryId: atasan.id, tags: ['katun'] }))
    const topi = await create(product('Topi Rajut', 40_000))
    const body = { name: 'Murah', kind: 'auto', match: 'any', conditions: [{ field: 'price', op: 'lte', value: 50_000 }, { field: 'tags', op: 'contains', value: 'katun' }], productIds: [] }

    const preview = await call(`${C}/preview`, { method: 'POST', cookie: admin, body })
    expect(names((await preview.json<{ items: ProductSummary[] }>()).items)).toEqual(['Topi Rajut', 'Kaos Polos'])

    const catalog = await (await call(C, { method: 'POST', cookie: admin, body: { ...body, match: 'all', conditions: [body.conditions[0]] } })).json<Catalog>()
    expect(names((await get(catalog.id)).items)).toEqual(['Topi Rajut'])
    await call(`/api/admin/shopkit/products/${topi.code}`, { method: 'PUT', cookie: admin, body: product('Topi Rajut', 60_000) })
    expect((await get(catalog.id)).items).toEqual([])

    const list = await (await call(C, { cookie: admin })).json<CatalogSummary[]>()
    expect(list).toEqual([expect.objectContaining({ name: 'Murah', kind: 'auto', products: 0 })])
  })

  it('renames, keeps slugs unique, deletes, and is for staff only', async () => {
    const a = await (await call(C, { method: 'POST', cookie: admin, body: { name: 'Promo', kind: 'manual', match: 'all', conditions: [], productIds: [] } })).json<Catalog>()
    const b = await (await call(C, { method: 'POST', cookie: admin, body: { name: 'Promo', kind: 'manual', match: 'all', conditions: [], productIds: [] } })).json<Catalog>()
    expect(b.slug).toBe('promo-2')
    const renamed = await call(`${C}/${a.id}`, { method: 'PUT', cookie: admin, body: { name: 'Promo Akhir Tahun', slug: 'promo-2', kind: 'manual', match: 'all', conditions: [], productIds: [] } })
    expect(await renamed.json()).toEqual({ errors: { slug: 'Slug sudah dipakai katalog lain.' } })
    expect((await call(`${C}/${a.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${C}/${a.id}`, { cookie: admin })).status).toBe(404)

    const member = await accountSession(admin, 'kasir')
    expect((await call(C, { cookie: member })).status).toBe(403)
  })
})
