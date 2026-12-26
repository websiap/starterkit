import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings, Product } from './contract'
import type { OrderCreated, PaymentStatus, ShippingStatus, StoreInvoice } from './order'
import { PAYMENT_STATUS_LABELS, SHIPPING_STATUS_LABELS } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { backupText, inMain, poShop, restored } from './po.sample'
import { orderReviews } from './reviews'
import { averageText, HIDE_REASONS, reviewOpensAt, SHIPPED_WAIT, type ReviewList } from './review'
import { bootstrapAdmin, call } from '../../../tests/helpers'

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
    expect(open.sort()).toEqual(['cod delivered 0', 'paid delivered 0', 'paid none 0', `paid shipped ${1000 + SHIPPED_WAIT}`])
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
