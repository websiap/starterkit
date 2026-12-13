import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Category, Product, ProductInput, ProductSummary, StockHistoryRow, StockRow } from './contract'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const API = '/api/admin/shopkit/products'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

/** SPEC acceptance 1: Ukuran (M, L) × Warna (Hitam, Putih); L costs more; one stock pool of 10. */
function kaos(extra: Partial<ProductInput> = {}): ProductInput {
  return {
    name: 'Kaos Polos Katun', description: 'Adem dan nyaman.', visibility: 'public', categoryId: null, tags: ['kaos', 'katun'], images: [],
    minQty: 1, maxQty: null, trackStock: true, allowBackorder: false, length: null, width: null, height: null,
    varyPrice: true, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '', seoHidden: false,
    groups: [
      { name: 'Ukuran', options: [{ ref: 1, name: 'M' }, { ref: 2, name: 'L' }] },
      { name: 'Warna', options: [{ ref: 1, name: 'Hitam' }, { ref: 2, name: 'Putih' }] },
    ],
    resellerRules: [], priceRules: [
      { opts: [2, null], minQty: 1, price: 90_000, compareAt: 110_000, cost: 55_000 },
      { opts: [null, null], minQty: 1, price: 85_000, compareAt: 100_000, cost: 50_000 },
    ],
    stockRules: [{ opts: [null, null], sku: 'KAOS-001', stock: 10 }],
    weightRules: [{ opts: [null, null], grams: 200 }],
    ...extra,
  }
}

const create = async (input: ProductInput = kaos()) => {
  const response = await call(API, { method: 'POST', cookie: admin, body: input })
  expect(response.status).toBe(201)
  return response.json<Product>()
}
const save = (code: string, input: ProductInput) => call(`${API}/${code}`, { method: 'PUT', cookie: admin, body: input })
const list = async (query = '') => (await call(`${API}${query}`, { cookie: admin })).json<ListPage<ProductSummary>>()
const history = async () => (await (await call('/api/admin/shopkit/stock-history', { cookie: admin })).json<ListPage<StockHistoryRow>>()).items
const errorsOf = async (response: Response) => { expect(response.status).toBe(422); return (await response.json<{ errors: Record<string, string> }>()).errors }

describe('products', () => {
  it('creates a product with Berdu’s rules and lists it with its price range and stock', async () => {
    const product = await create()
    expect(product.code).toMatch(/^P-[A-Za-z0-9]{5}$/)
    expect(product).toMatchObject({ name: 'Kaos Polos Katun', slug: 'kaos-polos-katun', groups: kaos().groups, priceRules: kaos().priceRules, weightRules: kaos().weightRules })
    expect(product.stockRules).toEqual([{ id: expect.any(Number), opts: [null, null], sku: 'KAOS-001', stock: 10 }])
    expect((await (await call(`${API}/${product.code}`, { cookie: admin })).json<Product>())).toEqual(product)

    const page = await list()
    expect(page.items).toEqual([expect.objectContaining({ code: product.code, price_min: 85_000, price_max: 90_000, track_stock: 1, stock_total: 10, visibility: 'public', image: null, category: null })])
    // Created with stock: the first history row says so.
    expect(await history()).toEqual([expect.objectContaining({ product_code: product.code, rule: '* / *', change: 10, final: 10, reason: 'edit', actor: 'owner' })])
  })

  it('gives each product its own slug and searches and filters the list', async () => {
    const first = await create()
    const second = await create(kaos({ visibility: 'hidden' }))
    const third = await create(kaos({ name: 'Topi Rajut', slug: 'topi', groups: [], priceRules: [{ opts: [], minQty: 1, price: 40_000, compareAt: null, cost: null }], stockRules: [{ opts: [], sku: '', stock: 0 }], weightRules: [{ opts: [], grams: 80 }] }))
    expect([first.slug, second.slug, third.slug]).toEqual(['kaos-polos-katun', 'kaos-polos-katun-2', 'topi'])
    expect((await list('?q=topi')).items.map((p) => p.code)).toEqual([third.code])
    expect((await list('?visibility=hidden')).items.map((p) => p.code)).toEqual([second.code])
    expect((await list('?sort=price_min')).items[0]!.code).toBe(third.code)
    expect(await errorsOf(await save(first.code, kaos({ slug: 'topi' })))).toEqual({ slug: 'Slug sudah dipakai produk lain.' })
  })

  it('refuses rules that name missing options, vary when they should not, or leave no price', async () => {
    const bad = (input: Partial<ProductInput>) => call(API, { method: 'POST', cookie: admin, body: kaos(input) }).then(errorsOf)
    expect(await bad({ priceRules: [{ opts: [3, null], minQty: 1, price: 1, compareAt: null, cost: null }] })).toEqual({ priceRules: expect.stringContaining('ke-1') })
    expect(await bad({ varyPrice: false })).toEqual({ priceRules: expect.stringContaining('Apa Saja') })
    expect(await bad({ priceRules: [] })).toEqual({ priceRules: 'Tambahkan paling tidak satu harga (jumlah minimal 1).' })
    expect(await bad({ priceRules: [{ opts: [null, null], minQty: 5, price: 1, compareAt: null, cost: null }] })).toEqual({ priceRules: expect.any(String) })
    expect(await bad({ groups: [{ name: 'Ukuran', options: [{ ref: 1, name: 'M' }, { ref: 2, name: 'm' }] }] })).toEqual({ groups: 'Opsi "m" di grup "Ukuran" dipakai dua kali.', priceRules: expect.any(String), stockRules: expect.any(String), weightRules: expect.any(String) })
    expect(await bad({ name: ' ', categoryId: 999 })).toEqual({ name: expect.any(String) })
    expect(await bad({ categoryId: 999 })).toEqual({ categoryId: 'Kategori tidak ditemukan.' })
    expect((await list()).total).toBe(0)
  })

  it('keeps stock-rule identity on edit and records each stock change', async () => {
    const product = await create()
    const [pool] = product.stockRules
    const edited = kaos({ varyStock: true, stockRules: [{ id: pool!.id, opts: [null, null], sku: 'KAOS-001', stock: 7 }, { opts: [2, 2], sku: 'KAOS-LP', stock: 4 }] })
    edited.groups[0]!.options[1]!.name = 'Large'
    const response = await save(product.code, edited)
    expect(response.status).toBe(200)
    const saved = await response.json<Product>()
    expect(saved.groups[0]!.options).toEqual([{ ref: 1, name: 'M' }, { ref: 2, name: 'Large' }])
    expect(saved.stockRules).toEqual([{ id: pool!.id, opts: [null, null], sku: 'KAOS-001', stock: 7 }, { id: expect.any(Number), opts: [2, 2], sku: 'KAOS-LP', stock: 4 }])
    expect((await history()).map((h) => [h.rule, h.change, h.final, h.reason])).toEqual([['Large / Putih', 4, 4, 'edit'], ['* / *', -3, 7, 'edit'], ['* / *', 10, 10, 'edit']])
    expect((await list()).items[0]!.stock_total).toBe(11)

    const foreign = await create(kaos({ name: 'Lain' }))
    expect(await errorsOf(await save(product.code, kaos({ stockRules: [{ id: foreign.stockRules[0]!.id, opts: [null, null], sku: '', stock: 1 }] })))).toEqual({ stockRules: 'Aturan stok tidak ditemukan. Muat ulang halaman.' })
    expect((await save('P-zzzzz', kaos())).status).toBe(404)
  })

  it('duplicates as a hidden copy without stock, and deletes keeping the history', async () => {
    const product = await create()
    const response = await call(`${API}/${product.code}/duplicate`, { method: 'POST', cookie: admin })
    expect(response.status).toBe(201)
    const copy = await response.json<Product>()
    expect(copy).toMatchObject({ name: 'Kaos Polos Katun (Salinan)', visibility: 'hidden', slug: 'kaos-polos-katun-salinan', priceRules: product.priceRules })
    expect(copy.code).not.toBe(product.code)
    expect(copy.stockRules.map((r) => r.stock)).toEqual([0])

    expect((await call(`${API}/${product.code}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${product.code}`, { cookie: admin })).status).toBe(404)
    expect(await history()).toEqual([expect.objectContaining({ product_code: null, product_name: 'Kaos Polos Katun', change: 10 })])
  })

  it('is for staff only', async () => {
    const member = await accountSession(admin, 'kasir')
    expect((await call(API, { cookie: member })).status).toBe(403)
    expect((await call(API, { method: 'POST', cookie: member, body: kaos() })).status).toBe(403)
  })
})

describe('product images', () => {
  const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8 '].map((c) => c.charCodeAt(0)), Array(16).fill(1)))
  const upload = async () => {
    const form = new FormData()
    form.append('file', new File([WEBP], 'x', { type: 'image/webp' }))
    const response = await exports.default.fetch(new Request(`${ORIGIN}/api/admin/shopkit/media`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: admin }, body: form }))
    return (await response.json<{ key: string }>()).key
  }
  const exists = async (key: string) => (await env.FILES.head(key)) !== null

  it('deletes images a save or a delete leaves unused, but not those another product uses', async () => {
    const [a, b, c] = [await upload(), await upload(), await upload()]
    const product = await create(kaos({ images: [a, b] }))
    await create(kaos({ name: 'Lain', images: [b] }))
    expect((await list()).items.find((p) => p.code === product.code)?.image).toBe(a)

    expect((await save(product.code, kaos({ images: [b, c] }))).status).toBe(200)
    expect([await exists(a), await exists(b), await exists(c)]).toEqual([false, true, true])
    await call(`${API}/${product.code}`, { method: 'DELETE', cookie: admin })
    expect([await exists(b), await exists(c)]).toEqual([true, false])
    await env.FILES.delete(b)
  })
})

describe('categories', () => {
  const C = '/api/admin/shopkit/categories'
  const categories = async () => (await call(C, { cookie: admin })).json<Category[]>()

  it('adds, renames, orders, counts, and deletes categories', async () => {
    const atasan = await (await call(C, { method: 'POST', cookie: admin, body: { name: 'Atasan' } })).json<Category>()
    const topi = await (await call(C, { method: 'POST', cookie: admin, body: { name: 'Topi & Aksesoris' } })).json<Category>()
    expect(topi.slug).toBe('topi-aksesoris')
    expect((await call(C, { method: 'POST', cookie: admin, body: { name: 'atasan' } })).status).toBe(422)
    await create(kaos({ categoryId: atasan.id }))
    expect((await call(`${C}/${topi.id}`, { method: 'PUT', cookie: admin, body: { name: 'Aksesoris' } })).status).toBe(200)
    expect((await call(`${C}/order`, { method: 'POST', cookie: admin, body: { ids: [topi.id, atasan.id] } })).status).toBe(200)
    expect((await categories()).map((c) => [c.name, c.products])).toEqual([['Aksesoris', 0], ['Atasan', 1]])
    expect((await list()).items[0]!.category).toBe('Atasan')

    expect((await call(`${C}/${atasan.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await list()).items[0]!.category).toBeNull()
    expect((await call(`${C}/${atasan.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })
})

describe('Kelola Stok', () => {
  const I = '/api/admin/shopkit/inventory'

  it('lists stock rules, adds and sets stock, and records who did it', async () => {
    const product = await create(kaos({ varyStock: true, stockRules: [{ opts: [2, null], sku: 'L', stock: 2 }, { opts: [null, null], sku: 'ALL', stock: 10 }] }))
    const rows = (await (await call(`${I}?sort=stock`, { cookie: admin })).json<ListPage<StockRow>>()).items
    expect(rows.map((r) => [r.product_code, r.rule, r.sku, r.stock])).toEqual([[product.code, 'L / *', 'L', 2], [product.code, '* / *', 'ALL', 10]])

    const added = await call(`${I}/${rows[0]!.id}`, { method: 'POST', cookie: admin, body: { mode: 'add', qty: 5 } })
    expect(await added.json()).toMatchObject({ stock: 7 })
    expect(await (await call(`${I}/${rows[1]!.id}`, { method: 'POST', cookie: admin, body: { mode: 'set', qty: 3 } })).json()).toMatchObject({ stock: 3 })
    expect((await call(`${I}/${rows[1]!.id}`, { method: 'POST', cookie: admin, body: { mode: 'add', qty: 0 } })).status).toBe(400)
    expect((await call(`${I}/999999`, { method: 'POST', cookie: admin, body: { mode: 'add', qty: 1 } })).status).toBe(404)
    expect((await history()).slice(0, 2).map((h) => [h.rule, h.change, h.final, h.reason, h.actor])).toEqual([['* / *', -7, 3, 'set', 'owner'], ['L / *', 5, 7, 'add', 'owner']])
    expect((await list()).items[0]!.stock_total).toBe(10)
  })
})
