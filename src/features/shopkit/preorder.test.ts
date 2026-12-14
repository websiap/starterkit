import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneralSettings, Product } from './contract'
import type { AdminOrder, CheckoutPreview, OrderCreated } from './order'
import { BUYER, productInput, readyStore } from './order.sample'
import { readyOf } from './preorder'
import { orderVariables } from './templates'
import type { ListPage } from '@/features/list/contract'
import type { OrderSummary } from './order'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const PRODUCTS = '/api/admin/shopkit/products'
const GENERAL = '/api/admin/shopkit/general'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const create = (extra: Record<string, unknown>) => call(PRODUCTS, { method: 'POST', cookie: admin, body: productInput(5, extra) })
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
const setFeature = async (on: boolean) => {
  const current = await (await call(GENERAL, { cookie: admin })).json<GeneralSettings>()
  expect((await call(GENERAL, { method: 'PUT', cookie: admin, body: { ...current, preorder: on } })).status).toBe(200)
}
const preview = (lines: unknown[]) => call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines, district: null, shipping: '', payment: '', coupon: '', email: '' } })
  .then((r) => r.json<CheckoutPreview>())
const errorsOf = async (response: Response) => (await response.json<{ errors?: Record<string, string> }>()).errors

describe('pre-order setting', () => {
  it('is off by default, saved on General, and public for the storefront and the product form', async () => {
    const initial = await (await call(GENERAL, { cookie: admin })).json<GeneralSettings>()
    expect(initial.preorder).toBe(false)
    const saved = await call(GENERAL, { method: 'PUT', cookie: admin, body: { ...initial, preorder: true } })
    expect(await saved.json()).toMatchObject({ preorder: true })
    expect((await (await call('/api/auth/settings')).json<Record<string, unknown>>())['shopkit.preorder']).toBe(true)
  })
})

describe('pre-order products', () => {
  it('saves a processing time or a ready date, and clears it', async () => {
    const days = await (await create({ preorder: { days: 14 } })).json<Product>()
    expect(days.preorder).toEqual({ days: 14 })
    expect((await (await call(`${PRODUCTS}/${days.code}`, { cookie: admin })).json<Product>()).preorder).toEqual({ days: 14 })

    const date = await (await create({ name: 'Buku', preorder: { date: '2027-01-31' } })).json<Product>()
    expect(date.preorder).toEqual({ date: '2027-01-31' })

    const cleared = await call(`${PRODUCTS}/${date.code}`, { method: 'PUT', cookie: admin, body: productInput(5, { name: 'Buku', preorder: null }) })
    expect((await cleared.json<Product>()).preorder).toBeNull()
    expect((await (await create({ name: 'Ready' })).json<Product>()).preorder).toBeNull()
  })

  it('keeps the estimate when the feature is off (the form only hides it)', async () => {
    const product = await (await create({ preorder: { days: 3 } })).json<Product>()
    expect((await (await call(GENERAL, { cookie: admin })).json<GeneralSettings>()).preorder).toBe(false)
    expect((await (await call(`${PRODUCTS}/${product.code}`, { cookie: admin })).json<Product>()).preorder).toEqual({ days: 3 })
  })

  it('refuses a bad estimate, both kinds at once, and a digital pre-order', async () => {
    for (const preorder of [{ days: 0 }, { days: 366 }, { days: 1.5 }, { date: '2027-02-30' }, { date: '31-01-2027' }, { date: '' }, { days: 3, date: '2027-01-31' }, {}, 'x']) {
      const response = await create({ preorder })
      expect(response.status, JSON.stringify(preorder)).toBe(422)
      expect(await errorsOf(response)).toEqual({ preorder: expect.stringContaining('waktu proses') })
    }
    const digital = await create({ preorder: { days: 3 }, trackStock: false, digital: true, digitalNote: 'Link dikirim.', weightRules: [{ opts: [], grams: 0 }] })
    expect(await errorsOf(digital)).toEqual({ preorder: 'Produk digital tidak bisa pre-order.' })
  })
})

describe('pre-order in the store', () => {
  /** A store with COD on, a ready product (Kaos, 50.000) and a pre-order book (Buku, 80.000, 2 in quota). */
  const setup = async () => {
    const store = await readyStore(admin, 10)
    await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body: {
      bankTransfer: true, instructions: '', uniqueCode: 'off', uniqueCodeMax: 999,
      accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }], cod: true, codNote: '',
    } })
    const book = await (await create({ name: 'Buku Baru', slug: 'buku-baru', preorder: { days: 14 }, stockRules: [{ opts: [], sku: '', stock: 2 }],
      priceRules: [{ opts: [], minQty: 1, price: 80_000, compareAt: null, cost: null }] })).json<Product>()
    const body = (lines: unknown[], total: number, payment = 'transfer') => ({ ...BUYER, lines, shipping: `courier:${store.courier.id}`, payment, expectedTotal: total + 10_000 })
    return { ...store, book, body }
  }

  it('shows the badge and estimate only while the feature is on', async () => {
    await setup()
    expect(await (await call('/produk/buku-baru')).text()).not.toContain('PRE ORDER')
    expect(await (await call('/produk')).text()).not.toContain('Pre Order')
    await setFeature(true)
    const page = await (await call('/produk/buku-baru')).text()
    expect(page).toContain('"preorder":{"days":14}')
    expect(await (await call('/produk')).text()).toContain('>Pre Order<')
  })

  it('marks pre-order lines, keeps COD out, and snapshots the estimate on the order', async () => {
    const { book, product, body } = await setup()
    await setFeature(true)
    const lines = [{ code: book.code, combo: [], qty: 1 }, { code: product.code, combo: [], qty: 1 }]
    const shown = await preview(lines)
    expect(shown.cart).toMatchObject({ preorder: true, lines: [{ preorder: { days: 14 } }, { preorder: null }] })
    expect(shown.payments).toMatchObject({ transfer: true, cod: false })
    expect((await preview([lines[1]])).payments.cod).toBe(true)

    expect((await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.90', body: body(lines, 130_000, 'cod') })).status).toBe(422)
    const created = await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.91', body: body(lines, 130_000) })
    expect(created.status).toBe(201)
    const { number } = await created.json<OrderCreated>()
    // A later edit of the product does not change what the order was sold with.
    await call(`${PRODUCTS}/${book.code}`, { method: 'PUT', cookie: admin, body: productInput(2, { name: 'Buku Baru', slug: 'buku-baru', preorder: { date: '2027-03-01' },
      priceRules: [{ opts: [], minQty: 1, price: 80_000, compareAt: null, cost: null }] }) })
    expect(await inDb((sql) => sql.exec(`SELECT i.name, i.preorder_days AS days, i.preorder_date AS date FROM shopkit_order_items i
      JOIN shopkit_orders o ON o.id = i.order_id WHERE o.number = ? ORDER BY i.position`, number).toArray())).toEqual([
      { name: 'Buku Baru', days: 14, date: null }, { name: 'Kaos', days: null, date: null }])
  })

  it('says the quota is gone when a pre-order runs out', async () => {
    const { book } = await setup()
    await setFeature(true)
    const shown = await preview([{ code: book.code, combo: [], qty: 3 }])
    expect(shown.cart.lines[0]).toMatchObject({ qty: 2, message: 'Jumlah disesuaikan, kuota tersisa 2.' })
    await inDb((sql) => sql.exec('UPDATE shopkit_stock_rules SET stock = 0 WHERE product_id = ?', book.id))
    expect((await preview([{ code: book.code, combo: [], qty: 1 }])).cart.lines[0]).toMatchObject({ problem: 'sold_out', message: 'Kuota pre-order habis.' })
  })

  it('sells every product as ready stock while the feature is off', async () => {
    const { book, body } = await setup()
    const lines = [{ code: book.code, combo: [], qty: 1 }]
    const shown = await preview(lines)
    expect(shown.cart).toMatchObject({ preorder: false, lines: [{ preorder: null }] })
    expect(shown.payments.cod).toBe(true)
    const { number } = await (await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.92', body: body(lines, 80_000) })).json<OrderCreated>()
    expect(await inDb((sql) => sql.exec(`SELECT i.preorder_days AS days FROM shopkit_order_items i JOIN shopkit_orders o ON o.id = i.order_id WHERE o.number = ?`, number).one())).toEqual({ days: null })
  })

  it('keeps the estimate an item was sold with when staff edit the order, and takes the product\'s for a new item', async () => {
    const { book, product, body } = await setup()
    await setFeature(true)
    const placed = await (await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.93', body: body([{ code: book.code, combo: [], qty: 1 }], 80_000) })).json<OrderCreated>()
    await call(`${PRODUCTS}/${book.code}`, { method: 'PUT', cookie: admin, body: productInput(2, { name: 'Buku Baru', slug: 'buku-baru', preorder: { days: 30 },
      priceRules: [{ opts: [], minQty: 1, price: 80_000, compareAt: null, cost: null }] }) })
    await call(`${PRODUCTS}/${product.code}`, { method: 'PUT', cookie: admin, body: productInput(10, { preorder: { date: '2027-03-01' } }) })
    const order = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    const response = await call(`/api/admin/shopkit/orders/${placed.number}`, { method: 'PUT', cookie: admin, body: {
      items: [{ position: 0, qty: 2, price: 80_000 }, { code: product.code, combo: [], qty: 1, price: null }],
      name: order.buyer.name, phone: order.buyer.phone, email: order.buyer.email, pickup: false, district: order.address!.district, address: order.address!.line,
      postalCode: order.address!.postalCode, shippingName: order.shipping.name, shippingCost: order.shipping.cost, shippingEstimate: order.shipping.estimate, dropshipper: null,
    } })
    expect(response.status).toBe(200)
    expect(await inDb((sql) => sql.exec(`SELECT i.preorder_days AS days, i.preorder_date AS date FROM shopkit_order_items i
      JOIN shopkit_orders o ON o.id = i.order_id WHERE o.number = ? ORDER BY i.position`, placed.number).toArray())).toEqual([
      { days: 14, date: null }, { days: null, date: '2027-03-01' }])
  })
})

describe('pre-order orders', () => {
  it('dates a pre-order from payment plus the longest processing time, or its latest date', () => {
    const paid = Date.UTC(2027, 0, 10, 20) // 11 Jan 03:00 in Jakarta
    expect(readyOf(null, null, paid, 'Asia/Jakarta')).toBeNull()
    expect(readyOf(14, null, null, 'Asia/Jakarta')).toEqual({ ready: null, days: 14 })
    expect(readyOf(14, null, paid, 'Asia/Jakarta')).toEqual({ ready: '2027-01-25', days: 14 })
    expect(readyOf(14, '2027-02-01', paid, 'Asia/Jakarta')).toEqual({ ready: '2027-02-01', days: 14 })
    expect(readyOf(30, '2027-02-01', paid, 'Asia/Jakarta')).toEqual({ ready: '2027-02-10', days: 30 })
    expect(readyOf(null, '2027-02-01', null, 'Asia/Jakarta')).toEqual({ ready: '2027-02-01', days: null })
  })

  it('shows staff and the buyer the estimate, filters and exports pre-orders, and names them in emails', async () => {
    const store = await readyStore(admin, 10)
    await setFeature(true)
    const book = await (await create({ name: 'Buku Baru', slug: 'buku-baru', preorder: { days: 14 }, priceRules: [{ opts: [], minQty: 1, price: 80_000, compareAt: null, cost: null }] })).json<Product>()
    const ready = await store.order(1)
    const placed = await (await call('/api/shopkit/checkout', { method: 'POST', ip: '203.0.113.95', body: {
      ...BUYER, lines: [{ code: book.code, combo: [], qty: 1 }], shipping: `courier:${store.courier.id}`, payment: 'transfer', expectedTotal: 90_000,
    } })).json<OrderCreated>()
    const detail = async () => (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()

    const unpaid = await detail()
    expect(unpaid.preorder).toEqual({ ready: null, days: 14 })
    expect(unpaid.items[0]!.preorder).toEqual({ days: 14 })
    expect((await (await call(`/api/admin/shopkit/orders/${ready.number}`, { cookie: admin })).json<AdminOrder>()).preorder).toBeNull()
    expect(orderVariables(unpaid, { origin: 'https://toko.example', timeZone: 'Asia/Jakarta', staffName: '' }).products)
      .toBe('1 x Buku Baru [Pre Order: Siap 14 hari setelah dibayar]')
    expect(await (await call(placed.url)).text()).toContain('Siap 14 hari setelah dibayar')

    expect((await call(`/api/admin/shopkit/orders/${placed.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })).status).toBe(200)
    const paid = await detail()
    const expected = readyOf(14, null, paid.paidAt, 'Asia/Jakarta')!.ready!
    expect(paid.preorder).toEqual({ ready: expected, days: 14 })
    expect(await (await call(placed.url)).text()).toContain('Perkiraan siap')

    const list = async (query: string) => (await (await call(`/api/admin/shopkit/orders?${query}`, { cookie: admin })).json<ListPage<OrderSummary>>()).items
    expect((await list('')).map((o) => [o.number, o.preorder])).toEqual([[placed.number, true], [ready.number, false]])
    expect((await list('preorder=1')).map((o) => o.number)).toEqual([placed.number])

    const csv = async (query: string) => (await (await call(`/api/admin/shopkit/export/orders?${query}`, { cookie: admin })).text()).slice(1).trimEnd().split('\r\n').map((l) => l.split(';'))
    const [header, ...rows] = await csv('')
    const column = header!.indexOf('Pre Order')
    expect(rows.map((r) => [r[0], r[column]])).toEqual([[placed.number, expect.stringContaining('Perkiraan siap')], [ready.number, '']])
    expect((await csv('preorder=1')).slice(1).map((r) => r[0])).toEqual([placed.number])
  })
})
