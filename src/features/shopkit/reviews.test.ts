import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings, Product } from './contract'
import type { AdminOrder, OrderCreated, PaymentStatus, ShippingStatus, StoreInvoice } from './order'
import { PAYMENT_STATUS_LABELS, SHIPPING_STATUS_LABELS } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { backupText, inMain, poShop, restored } from './po.sample'
import { invalidateStorefrontCache } from './cache'
import { productJsonLd } from './json-ld'
import { orderVariableNames } from './email-templates'
import type { StaffMember } from './permissions'
import { orderVariables } from './templates'
import type { OrderWhatsapp } from './whatsapp'
import { orderReviews, storeReviews } from './reviews'
import { averageText, HIDE_REASONS, reviewOpensAt, SHIPPED_WAIT, type ReviewList } from './review'
import { storeCatalog, storeHome, storeList } from './storefront'
import { accountSession, bootstrapAdmin, call, MULTIPLE_ADMINS } from '../../../tests/helpers'

const API = '/api/admin/shopkit'
let admin = ''
let ip = 0
const send = (path: string, method = 'GET', body?: unknown, cookie = admin) => call(`${API}/${path}`, { method, cookie, ...(body === undefined ? {} : { body }) })
const turn = async (reviews: boolean) => expect((await send('general', 'PUT', { ...await (await send('general')).json<GeneralSettings>(), reviews })).status).toBe(200)
const review = (order: OrderCreated, product: string, input: Record<string, unknown> = {}, from = `198.51.100.${++ip % 250}`) =>
  call(`/api/shopkit/invoice/${order.number}/review`, { method: 'PUT', ip: from, body: { secret: order.secret, product, rating: 5, body: 'Bagus', name: 'Budi', ...input } })
const remove = (order: OrderCreated, product: string) => call(`/api/shopkit/invoice/${order.number}/review`, { method: 'DELETE', body: { secret: order.secret, product } })
const invoice = async (order: OrderCreated) => (await call(`/api/shopkit/invoice/${order.number}?s=${order.secret}`)).json<StoreInvoice>()
const forms = async (order: OrderCreated) => (await invoice(order)).reviews.map((r) => r.code)
const list = async (query = '') => (await send(`reviews${query}`)).json<ReviewList>()
const act = (id: number, body: unknown) => send(`reviews/${id}`, 'POST', body)
const act200 = async (id: number, body: unknown) => expect((await act(id, body)).status).toBe(200)
const pay = async (order: OrderCreated, body: unknown = { action: 'paid' }) => expect((await send(`orders/${order.number}/payment`, 'POST', body)).status).toBe(200)
const ship = async (order: OrderCreated, body: unknown = { action: 'ship', courier: 'JNE', resi: 'X1', items: null }) => {
  const answer = await send(`orders/${order.number}/shipping`, 'POST', body)
  expect([answer.status, answer.ok ? '' : await answer.clone().text()]).toEqual([200, ''])
}
const deliver = async (order: OrderCreated) => { await pay(order); await ship(order); await ship(order, { action: 'delivered' }) }
/** What the product keeps, checked against its rows. */
const totals = (code: string) => inMain((sql) => {
  const kept = sql.exec<{ id: number; c: number; s: number }>('SELECT id, review_count AS c, review_sum AS s FROM shopkit_products WHERE code = ?', code).one()
  const rows = sql.exec('SELECT count(*) AS c, coalesce(sum(rating), 0) AS s FROM shopkit_reviews WHERE product_id = ? AND hidden_at IS NULL AND deleted_at IS NULL', kept.id).one()
  expect({ c: kept.c, s: kept.s }).toEqual(rows)
  return [kept.c, kept.s]
})

describe('when the form opens (TC-02)', () => {
  it('follows the table for every pair of statuses', () => {
    const open: string[] = []
    for (const payment of Object.keys(PAYMENT_STATUS_LABELS) as PaymentStatus[]) for (const shipping of Object.keys(SHIPPING_STATUS_LABELS) as ShippingStatus[]) {
      const at = reviewOpensAt({ payment, shipping, lastShipment: 1000 })
      if (at !== null) open.push(`${payment} ${shipping} ${at}`)
    }
    expect(open.sort()).toEqual(['cod delivered 0', 'paid delivered 0', 'paid none 0', `paid shipped ${1000 + SHIPPED_WAIT}`,
      'refund_rejected delivered 0', 'refund_rejected none 0', `refund_rejected shipped ${1000 + SHIPPED_WAIT}`])
    expect(reviewOpensAt({ payment: 'paid', shipping: 'shipped', lastShipment: null })).toBeNull()
  })
})

describe('reviews', () => {
  let store: Awaited<ReturnType<typeof readyStore>>
  beforeEach(async () => {
    admin = (await bootstrapAdmin()).cookie
    store = await readyStore(admin, 50)
    await turn(true)
  })
  const addProduct = async (name: string) => (await send('products', 'POST', productInput(10, { name }))).json<Product>()
  const checkout = async (codes: string[]) => {
    const answer = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.9', body: { ...BUYER, lines: codes.map((code) => ({ code, combo: [], qty: 1 })),
      shipping: `courier:${store.courier.id}`, payment: 'transfer', expectedTotal: 50_000 * codes.length + 10_000 } })
    expect([answer.status, answer.ok ? '' : await answer.clone().text()]).toEqual([201, ''])
    return answer.json<OrderCreated>()
  }

  it('TC-02: closed until paid and sent, opens three days after the last shipment, or at Semua Sampai', async () => {
    const order = await store.order(2), code = store.product.code
    const closed = async () => { expect(await forms(order)).toEqual([]); expect(await (await review(order, code)).json()).toEqual({ error: 'Pesanan ini belum bisa diulas.' }) }
    await closed()
    await pay(order); await closed()
    await ship(order, { action: 'ship', courier: 'JNE', resi: 'X1', items: [{ position: 0, qty: 1 }] }); await closed()
    await ship(order); await closed()
    const at = (offset: number) => inMain((sql) => {
      const row = sql.exec<{ id: number; payment_status: PaymentStatus; shipping_status: ShippingStatus; at: number }>('SELECT id, payment_status, shipping_status, (SELECT max(created_at) FROM shopkit_shipments) AS at FROM shopkit_orders WHERE number = ?', order.number).one()
      return orderReviews(sql, row, row.at + SHIPPED_WAIT + offset).length
    })
    expect([await at(-60_000), await at(0), await at(60_000)]).toEqual([0, 1, 1])
    await inMain((sql) => { sql.exec('UPDATE shopkit_shipments SET created_at = ? WHERE id = (SELECT min(id) FROM shopkit_shipments)', Date.now() - 2 * SHIPPED_WAIT) })
    await closed() // the last shipment counts, not the first
    await ship(order, { action: 'delivered' })
    expect(await forms(order)).toEqual([code])
    expect((await review(order, code)).status).toBe(200)
    // A return or refund closes it for new reviews; the one written before stays and can still be changed and deleted.
    await pay(order, { action: 'refund', mode: 'total', reason: 'Rusak' })
    expect(await forms(order)).toEqual([code])
    expect((await review(order, code, { rating: 1 })).status).toBe(200)
    expect(await totals(code)).toEqual([1, 1])
    expect((await remove(order, code)).status).toBe(200)
    await closed()
  })

  it('TC-02: a refund the buyer asks for closes the form; refusing it opens the form again', async () => {
    const order = await store.order(1), code = store.product.code
    await deliver(order)
    await inMain((sql) => { sql.exec(`UPDATE shopkit_orders SET payment_status = 'refund_requested'`) })
    expect([await forms(order), (await review(order, code)).status]).toEqual([[], 409])
    await pay(order, { action: 'reject_refund', reason: 'Barang sesuai pesanan' })
    expect([await forms(order), (await review(order, code)).status]).toEqual([[code], 200])
  })

  it('TC-03: a wrong secret, number, or product answers 404; an archived product has no form', async () => {
    const other = await addProduct('Topi'), kemeja = await addProduct('Kemeja')
    const order = await checkout([store.product.code, kemeja.code])
    await deliver(order)
    for (const wrong of [{ ...order, secret: 'x' }, { ...order, secret: '' }, { ...order, number: 'TB-9' }]) {
      expect((await review(wrong, store.product.code)).status).toBe(404)
      expect((await remove(wrong, store.product.code)).status).toBe(404)
    }
    expect((await review(order, other.code)).status).toBe(404)
    expect((await remove(order, store.product.code)).status).toBe(404) // nothing to delete
    expect((await forms(order)).sort()).toEqual([store.product.code, kemeja.code].sort())

    // Deleting a sold product archives it, which hides it.
    expect((await send(`products/${store.product.code}`, 'DELETE')).status).toBe(200)
    expect(await forms(order)).toEqual([kemeja.code])
    expect((await review(order, store.product.code)).status).toBe(409)
  })

  it('TC-03: the products of a bundle can be reviewed, each once', async () => {
    const kemeja = await addProduct('Kemeja'), code = store.product.code
    const bundle = await (await send('bundles', 'POST', { name: 'Paket', slug: '', description: '', image: null, visibility: 'public', priceType: 'total', priceValue: 0,
      groups: [{ name: 'Atasan', optional: 'no', products: [code] }, { name: 'Luar', optional: 'no', products: [kemeja.code] }] })).json<{ code: string }>()
    const answer = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.9', body: { ...BUYER, shipping: `courier:${store.courier.id}`, payment: 'transfer', expectedTotal: 160_000,
      lines: [{ code, combo: [], qty: 1 }, ...[code, kemeja.code].map((pick, group) => ({ code: pick, combo: [], qty: 1, bundle: { code: bundle.code, key: 'paket1', group } }))] } })
    if (answer.status !== 201) throw new Error(await answer.text())
    const order = await answer.json<OrderCreated>()
    await deliver(order)
    expect((await forms(order)).sort()).toEqual([code, kemeja.code].sort())
    expect((await review(order, kemeja.code)).status).toBe(200)
    expect(await totals(kemeja.code)).toEqual([1, 5])
  })

  it('TC-04: one review per order and product; another order of the same buyer adds one', async () => {
    const first = await store.order(1), second = await store.order(1, '203.0.113.51'), code = store.product.code
    await deliver(first); await deliver(second)
    expect((await review(first, code, { rating: 4 })).status).toBe(200)
    expect((await review(first, code, { rating: 2, body: 'Berubah pikiran' })).status).toBe(200)
    expect(await totals(code)).toEqual([1, 2])
    expect((await review(second, code, { rating: 5 })).status).toBe(200)
    expect(await totals(code)).toEqual([2, 7])
    expect((await list()).items.map((r) => [r.order, r.rating, r.body])).toEqual([[second.number, 5, 'Bagus'], [first.number, 2, 'Berubah pikiran']])
    expect((await invoice(first)).reviews[0]!.review).toEqual({ rating: 2, body: 'Berubah pikiran', name: 'Budi', reply: '', hidden: false })
    expect(averageText({ count: 3, sum: 14 })).toBe('4,7')
  })

  it('TC-05: each rule refuses with its message, and saving is limited', async () => {
    const order = await store.order(1), code = store.product.code
    await deliver(order)
    for (const [input, errors] of [
      [{ rating: 0 }, { rating: 'Pilih 1 sampai 5 bintang.' }], [{ rating: 6 }, { rating: 'Pilih 1 sampai 5 bintang.' }], [{ rating: 4.5 }, { rating: 'Pilih 1 sampai 5 bintang.' }],
      [{ rating: '5' }, { rating: 'Pilih 1 sampai 5 bintang.' }], [{ body: 'a'.repeat(1001) }, { body: 'Ulasan maksimal 1.000 karakter.' }],
      [{ name: 'a'.repeat(41) }, { name: 'Nama tampilan maksimal 40 karakter.' }],
    ] as const) {
      const answer = await review(order, code, input)
      expect([answer.status, await answer.json()]).toEqual([422, { errors }])
    }
    expect((await review(order, code, { body: 'a'.repeat(1000), name: 'a'.repeat(40) })).status).toBe(200)
    expect((await review(order, code, { body: '', name: 'Budi', hideName: true })).status).toBe(200)
    expect((await invoice(order)).reviews[0]!.review).toMatchObject({ body: '', name: '' })
    const { id } = (await list()).items[0]!
    const long = await act(id, { action: 'reply', reply: 'a'.repeat(501) })
    expect([long.status, await long.json()]).toEqual([422, { errors: { reply: 'Balasan maksimal 500 karakter.' } }])
    for (let n = 0; n < 20; n++) expect((await review(order, code, {}, '198.51.100.251')).status).toBe(200)
    const limited = await review(order, code, {}, '198.51.100.251')
    expect([limited.status, await limited.json()]).toEqual([429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' }])
  })

  it('TC-06: the numbers stay right, and a hidden review stays hidden after a change and after writing it anew', async () => {
    const first = await store.order(1), second = await store.order(1, '203.0.113.51'), code = store.product.code
    await deliver(first); await deliver(second)
    await review(first, code, { rating: 1, body: 'Kata-kata kasar sekali', name: 'Siapa Itu' }); await review(second, code, { rating: 4 })
    expect(await totals(code)).toEqual([2, 5])
    const id = (await list('?rating=1')).items[0]!.id
    await act200(id, { action: 'hide', reason: 'rude' }); expect(await totals(code)).toEqual([1, 4])
    await act200(id, { action: 'hide', reason: 'spam' }); expect(await totals(code)).toEqual([1, 4]) // hiding twice counts once
    await review(first, code, { rating: 3, body: 'Kata-kata kasar sekali' }); expect(await totals(code)).toEqual([1, 4])
    expect((await invoice(first)).reviews[0]!.review).toMatchObject({ hidden: true, rating: 3 })
    await act200(id, { action: 'show' }); expect(await totals(code)).toEqual([2, 7])
    await act200(id, { action: 'reply', reply: 'Maaf ya' }); expect(await totals(code)).toEqual([2, 7])
    await act200(id, { action: 'hide', reason: 'private' })
    expect((await remove(first, code)).status).toBe(200)
    expect((await remove(first, code)).status).toBe(404)
    expect((await list()).items).toHaveLength(1)
    expect((await act(id, { action: 'show' })).status).toBe(404)
    // The texts are in no table (a backup reads them all).
    const dump = () => inMain(backupText)
    for (const gone of ['Kata-kata kasar', 'Siapa Itu', 'Maaf ya']) expect(await dump()).not.toContain(gone)
    expect((await review(first, code, { rating: 5 })).status).toBe(200)
    expect(await totals(code)).toEqual([1, 4])
    expect((await list('?status=hidden')).items).toMatchObject([{ rating: 5, hidden: { reason: 'private', by: 'owner' } }])
    // A shown review leaves nothing behind.
    await remove(second, code)
    expect(await totals(code)).toEqual([0, 0])
    expect((await review(second, code)).status).toBe(200)
    expect(await totals(code)).toEqual([1, 5])
  })

  it('TC-08: staff hide with a listed reason, show, and reply; they cannot write a review or change one', async () => {
    const order = await store.order(1), code = store.product.code
    await deliver(order); await review(order, code, { rating: 2, body: 'Biasa saja' })
    const { id } = (await list()).items[0]!
    for (const reason of [undefined, '', 'low_rating', 'toString']) {
      const answer = await act(id, { action: 'hide', reason })
      expect([answer.status, await answer.json()]).toEqual([422, { errors: { reason: 'Pilih alasan menyembunyikan.' } }])
    }
    expect(Object.values(HIDE_REASONS)).toEqual(['Kata kasar', 'Data pribadi', 'Spam atau promosi', 'Bukan tentang produk'])
    for (const body of [{}, { action: 'edit', rating: 5 }, { action: 'reply' }]) expect((await act(id, body)).status).toBe(400)
    await act200(id, { action: 'reply', reply: 'Terima kasih', rating: 5, body: 'Luar biasa', name: 'Admin' })
    expect((await list()).items).toMatchObject([{ rating: 2, body: 'Biasa saja', name: 'Budi', reply: 'Terima kasih', order: order.number, product: code, productName: 'Kaos', hidden: null }])
    await act200(id, { action: 'reply', reply: '' })
    expect((await list()).items[0]!.reply).toBe('')
    expect((await act(999, { action: 'show' })).status).toBe(404)
    for (const [method, path] of [['POST', 'reviews'], ['PUT', `reviews/${id}`], ['PATCH', `reviews/${id}`], ['DELETE', `reviews/${id}`]] as const) expect((await send(path, method, { rating: 5 })).status).toBe(404)
  })

  it('lists by status, stars, and product, with the products that have one', async () => {
    const topi = await addProduct('Topi'), order = await checkout([store.product.code, topi.code])
    await deliver(order)
    await review(order, store.product.code, { rating: 5 }); await review(order, topi.code, { rating: 3 })
    const all = await list()
    expect(all.products).toEqual([{ code: store.product.code, name: 'Kaos' }, { code: topi.code, name: 'Topi' }])
    await act200(all.items[0]!.id, { action: 'hide', reason: 'offtopic' })
    const names = async (query: string) => (await list(query)).items.map((r) => r.productName)
    expect([await names('?status=shown'), await names('?status=hidden'), await names('?rating=5'), await names(`?product=${topi.code}`), await names('?rating=1')]).toEqual([['Kaos'], ['Topi'], ['Kaos'], ['Topi'], []])
    // A copy of a product starts without reviews.
    const copy = await (await send(`products/${store.product.code}/duplicate`, 'POST', {})).json<Product>()
    expect(await totals(copy.code)).toEqual([0, 0])
  })

  const html = async (path: string) => (await call(path)).text()
  const inCatalog = async () => { await send('catalogs', 'POST', { name: 'Pilihan', slug: 'pilihan', kind: 'manual', match: 'all', conditions: [], productIds: [store.product.id] }) }
  const LISTS = ['/', '/produk', '/katalog/pilihan']
  const jsonLd = (page: string) => JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(page)![1]!) as { aggregateRating?: unknown; offers: unknown }

  it('TC-01: off, the store has no trace of reviews; on again, they are back', async () => {
    await inCatalog()
    const order = await store.order(1), path = `/produk/${store.product.slug}`, invoicePath = `/invoice/${order.number}?s=${order.secret}`
    await deliver(order); await review(order, store.product.code, { body: 'Bahannya adem' })
    const pages = [...LISTS, path, invoicePath]
    const seen = async () => Object.fromEntries(await Promise.all(pages.map(async (page) => { const text = await html(page); return [page, /★|dari 5 bintang/.test(text) || /ulasan/i.test(text)] })))
    expect(Object.values(await seen())).toEqual(pages.map(() => true))
    expect((await call(`${path}/ulasan`)).status).toBe(200)
    await turn(false)
    expect(Object.values(await seen())).toEqual(pages.map(() => false))
    expect(jsonLd(await html(path)).aggregateRating).toBeUndefined()
    expect((await call(`${path}/ulasan`)).status).toBe(404)
    await turn(true)
    expect(Object.values(await seen())).toEqual(pages.map(() => true))
    expect(await html(path)).toContain('Bahannya adem')
  })

  it('TC-05, TC-07: public pages show plain text, "Pembeli" for a hidden name, and nothing else of the buyer', async () => {
    const [first, second] = [await store.order(1), await store.order(1, '203.0.113.51')], code = store.product.code, path = `/produk/${store.product.slug}`
    await deliver(first); await deliver(second)
    await review(first, code, { body: '<script>alert(1)</script> https://contoh.example', name: '<b>Budi</b>' })
    await review(second, code, { rating: 4, body: 'Oke', name: 'Rahasia Nama', hideName: true })
    await act200((await list('?rating=5')).items[0]!.id, { action: 'reply', reply: '<img src=x onerror=alert(2)>' })
    for (const page of [path, `${path}/ulasan`]) {
      const text = await html(page)
      for (const escaped of ['&lt;script&gt;alert(1)', '&lt;b&gt;Budi', '&lt;img src=x', 'Balasan toko', '>Pembeli<']) expect(text, page).toContain(escaped)
      for (const raw of ['<script>alert', '<b>Budi', '<img src=x', 'href="https://contoh.example']) expect(text, page).not.toContain(raw)
    }
    for (const page of ['/', '/produk', path, `${path}/ulasan`, `${path}/ulasan?sebelum=99`, `/api/shopkit/invoice/${first.number}`]) {
      const text = await html(page)
      for (const secret of [BUYER.email, BUYER.phone, '81234567890', first.number, second.number, first.secret, second.secret, 'Rahasia Nama', BUYER.address]) expect(text.includes(secret), `${page}: ${secret}`).toBe(false)
    }
    expect(await html(`${path}/ulasan`)).toContain('content="noindex"')
  })

  it('TC-09: a review changes the stars on cached lists without reading products again; a page reads at most 21 reviews', async () => {
    await inCatalog(); await addProduct('Topi')
    const orders = [await store.order(1), await store.order(1, '203.0.113.51')], { code, slug } = store.product
    for (const order of orders) await deliver(order)
    /** The stars on every cached list, with how often products were read for them. */
    const look = () => inMain((sql) => {
      let reads = 0
      const exec = sql.exec
      sql.exec = function (query: string, ...values: SqlStorageValue[]) { if (/shopkit_(products|price_rules|product_images)/.test(query)) reads++; return exec.call(sql, query, ...values) } as typeof sql.exec
      try {
        const home = storeHome(sql), cards = [...home.newest, ...home.catalogs[0]!.items, ...storeList(sql, {})!.items, ...storeList(sql, { sort: 'termurah' })!.items, ...storeCatalog(sql, 'pilihan')!.items]
        return { reads, stars: cards.filter((c) => c.slug === slug).map((c) => c.rating), others: cards.filter((c) => c.slug !== slug).every((c) => c.rating === null) }
      } finally { sql.exec = exec }
    })
    expect((await look()).reads).toBeGreaterThan(0)
    const five = (rating: unknown) => ({ reads: 0, stars: Array(5).fill(rating), others: true })
    expect(await look()).toEqual(five(null))
    await review(orders[0]!, code, { rating: 5 }); expect(await look()).toEqual(five({ count: 1, sum: 5 }))
    await review(orders[1]!, code, { rating: 2 }); expect(await look()).toEqual(five({ count: 2, sum: 7 }))
    expect(await html(`/produk/${slug}`)).toContain('3,5 dari 5 bintang, 2 ulasan')
    await act200((await list('?rating=2')).items[0]!.id, { action: 'hide', reason: 'spam' }); expect(await look()).toEqual(five({ count: 1, sum: 5 }))
    expect(await html(`/produk/${slug}`)).toContain('5,0 dari 5 bintang, 1 ulasan')
    await remove(orders[0]!, code); expect(await look()).toEqual(five(null))
    expect(await html(`/produk/${slug}`)).not.toContain('dari 5 bintang')

    // 45 reviews, from orders made up in the table.
    await inMain((sql) => {
      const cols = sql.exec<{ name: string }>("SELECT name FROM pragma_table_info('shopkit_orders') WHERE name NOT IN ('id', 'number')").toArray().map((r) => r.name).join()
      for (let n = 0; n < 45; n++) {
        const { id } = sql.exec<{ id: number }>(`INSERT INTO shopkit_orders (number, ${cols}) SELECT 'X' || ?, ${cols} FROM shopkit_orders WHERE number = ? RETURNING id`, n, orders[0]!.number).one()
        sql.exec('INSERT INTO shopkit_reviews (product_id, order_id, rating, body, created_at, updated_at) VALUES (?, ?, 4, ?, 1, 1)', store.product.id, id, `Ulasan ke-${n}.`)
      }
      sql.exec('UPDATE shopkit_products SET review_count = 45, review_sum = 180 WHERE id = ?', store.product.id)
      invalidateStorefrontCache(sql)
    })
    const shown = async (path: string) => [...(await html(path)).matchAll(/Ulasan ke-(\d+)\./g)].map((m) => Number(m[1]))
    const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i)
    expect(await shown(`/produk/${slug}`)).toEqual(range(44, 40))
    const seen: number[][] = []
    for (let path: string | undefined = `/produk/${slug}/ulasan`; path;) {
      seen.push(await shown(path))
      path = /href="([^"]*\?sebelum=\d+)"/.exec(await html(path))?.[1]
    }
    expect(seen).toEqual([range(44, 25), range(24, 5), range(4, 0)])
    const cost = await inMain((sql) => {
      const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = [], exec = sql.exec
      sql.exec = function (query: string, ...values: SqlStorageValue[]) { const cursor = exec.call(sql, query, ...values); if (query.includes('FROM shopkit_reviews')) cursors.push(cursor); return cursor } as typeof sql.exec
      try { invalidateStorefrontCache(sql); storeReviews(sql, slug, null); const first = cursors.map((c) => c.rowsRead); storeReviews(sql, slug, null); return { first, again: cursors.length } } finally { sql.exec = exec }
    })
    expect(cost).toEqual({ first: [21], again: 1 })
  })

  it('TC-10: the structured data has a rating only with a shown review, and the page\'s numbers', async () => {
    const orders = [await store.order(1), await store.order(1, '203.0.113.51'), await store.order(1, '203.0.113.52')], { code, slug } = store.product, path = `/produk/${slug}`
    expect(jsonLd(await html(path))).toEqual({ '@context': 'https://schema.org', '@type': 'Product', name: 'Kaos', url: `http://example.com${path}`, offers: { '@type': 'Offer', priceCurrency: 'IDR', price: 50_000, availability: 'https://schema.org/InStock' } })
    for (const [i, order] of orders.entries()) { await deliver(order); await review(order, code, { rating: [5, 5, 4][i] }) }
    const page = await html(path)
    expect(jsonLd(page).aggregateRating).toEqual({ '@type': 'AggregateRating', ratingValue: '4.7', reviewCount: 3 })
    expect(page).toContain('4,7 dari 5 bintang, 3 ulasan')
    for (const { id } of (await list()).items) await act200(id, { action: 'hide', reason: 'spam' })
    expect(jsonLd(await html(path)).aggregateRating).toBeUndefined()
    expect(productJsonLd('https://toko.example/x', { name: 'A', slug: 'a', images: ['m-1.webp'], min: 1000, max: 3000, rating: null })).toMatchObject({ image: ['https://toko.example/media/m-1.webp'], offers: { '@type': 'AggregateOffer', lowPrice: 1000, highPrice: 3000 } })
    expect(productJsonLd('https://toko.example/x', { name: 'A', slug: 'a', images: [], min: null, max: null, rating: null })).not.toHaveProperty('offers')
  })

  it('asks for a review: `review_link` and the WhatsApp template Minta Ulasan, only while the feature is on', async () => {
    const order = await store.order(1)
    const messages = async () => (await (await send(`orders/${order.number}/whatsapp`)).json<OrderWhatsapp>()).messages
    const names = async () => (await (await send('whatsapp-templates')).json<{ name: string }[]>()).map((t) => t.name)
    const link = `http://example.com/invoice/${order.number}?s=${order.secret}#ulasan`
    expect((await messages()).at(-1)).toMatchObject({ name: 'Minta Ulasan', text: expect.stringContaining(`\n${link}\n`) })
    expect(await names()).toContain('Minta Ulasan')
    const detail = await (await send(`orders/${order.number}`)).json<AdminOrder>(), ctx = { origin: 'http://example.com', timeZone: 'Asia/Jakarta', staffName: '' }
    expect([orderVariables(detail, { ...ctx, reviews: true }).review_link, orderVariables(detail, ctx).review_link]).toEqual([link, ''])
    expect([orderVariableNames(true).includes('review_link'), orderVariableNames(false).includes('review_link')]).toEqual([true, false])
    await turn(false)
    expect((await messages()).map((m) => m.name)).not.toContain('Minta Ulasan')
    expect(await names()).not.toContain('Minta Ulasan')
  })

  it.skipIf(!MULTIPLE_ADMINS)('TC-28: Lihat ulasan reads the list; only Sembunyikan dan balas ulasan changes a review', async () => {
    const order = await store.order(1)
    await deliver(order); await review(order, store.product.code)
    const { id } = (await list()).items[0]!, staff = await accountSession(admin, 'stafulasan', 'admin')
    const member = (await (await send('staff')).json<StaffMember[]>()).find((m) => m.username === 'stafulasan')!
    const answers = async (permissions: string[]) => {
      expect((await send(`staff/${member.id}`, 'PUT', { full: false, permissions })).status).toBe(200)
      return [(await send('reviews', 'GET', undefined, staff)).status, (await send(`reviews/${id}`, 'POST', { action: 'reply', reply: 'Terima kasih' }, staff)).status, (await send(`reviews/${id}`, 'POST', { action: 'hide', reason: 'spam' }, staff)).status]
    }
    expect(await answers(['product.view', 'order.view'])).toEqual([403, 403, 403])
    expect(await answers(['review.view'])).toEqual([200, 403, 403])
    expect(await answers(['review.moderate'])).toEqual([200, 200, 200])
    expect((await list()).items[0]!.hidden).toMatchObject({ by: 'stafulasan', reason: 'spam' })
  })

  it('off: no form and no answer, and nothing is lost', async () => {
    const order = await store.order(1), code = store.product.code
    await deliver(order); await review(order, code)
    const { id } = (await list()).items[0]!
    await turn(false)
    expect(await forms(order)).toEqual([])
    expect([(await review(order, code)).status, (await remove(order, code)).status, (await send('reviews')).status, (await act(id, { action: 'show' })).status]).toEqual([404, 404, 404, 404])
    await turn(true)
    expect((await list()).total).toBe(1)
    expect(await forms(order)).toEqual([code])
  })

  it('TC-11: a restored backup brings back reviews, replies, hidden ones, and the numbers', async () => {
    const orders = [await store.order(1), await store.order(1, '203.0.113.51'), await store.order(1, '203.0.113.52')], code = store.product.code
    for (const order of orders) { await deliver(order); await review(order, code, { rating: 4 }) }
    const ids = (await list()).items.map((r) => r.id)
    await act200(ids[0]!, { action: 'reply', reply: 'Terima kasih' }); await act200(ids[1]!, { action: 'hide', reason: 'spam' }); await act200(ids[2]!, { action: 'hide', reason: 'rude' })
    await remove(orders[0]!, code)
    const state = (sql: SqlStorage) => ({ reviews: sql.exec('SELECT * FROM shopkit_reviews ORDER BY id').toArray(), numbers: sql.exec('SELECT code, review_count, review_sum FROM shopkit_products').toArray() })
    const before = await inMain(state)
    expect(before.reviews).toHaveLength(3)
    expect(await restored(state)).toEqual(before)
  })
})

it('TC-03: an order from a PO List can be reviewed, but not a product the store refunded alone', async () => {
  const shop = await poShop(); admin = shop.admin
  await turn(true)
  const po = await shop.period()
  await po.fill(shop.budi, [2, 1]); await po.open()
  const number = await shop.pay(po, shop.budi, [2, 1])
  await pay({ number } as OrderCreated, { action: 'refund_item', position: 1, amount: 20_000, reason: 'Kosong' })
  await ship({ number } as OrderCreated); await ship({ number } as OrderCreated, { action: 'delivered' })
  const secret = await inMain((sql) => sql.exec<{ secret: string }>('SELECT secret FROM shopkit_orders WHERE number = ?', number).one().secret)
  const order: OrderCreated = { number, secret, url: '' }
  expect(await forms(order)).toEqual([shop.a.code])
  expect((await review(order, shop.a.code)).status).toBe(200)
  expect((await review(order, shop.b.code)).status).toBe(409)
})
