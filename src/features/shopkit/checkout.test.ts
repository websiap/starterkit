import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CheckoutPreview, OrderCreated, StoreInvoice } from './order'
import type { Courier } from './shipping'
import type { Product, ProductInput } from './contract'
import { upstream } from './region-data.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
let kurir: Courier
let staffCourier: Courier
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  upstream()
  await call('/api/admin/shopkit/regions/sync', { method: 'POST', cookie: admin })
  vi.restoreAllMocks()
  kurir = await (await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: {
    name: 'Kurir Kota', mode: 'checkout', note: '', image: null, hidden: false,
    rates: [{ region: '35', kind: 'per_kg', price: 15_000, estimate: '2-3 hari' }],
  } })).json<Courier>()
  staffCourier = await (await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: {
    name: 'Ekspedisi Luar Pulau', mode: 'staff', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 0, estimate: '' }],
  } })).json<Courier>()
  await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body: {
    bankTransfer: true, instructions: 'Transfer sesuai total.', uniqueCode: 'add', uniqueCodeMax: 999,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }], cod: false, codNote: '',
  } })
})
afterEach(() => { vi.restoreAllMocks() })

function product(name: string, price: number, extra: Partial<ProductInput> = {}): ProductInput {
  return {
    name, description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: true, allowBackorder: false,
    length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
    seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price, compareAt: null, cost: 31_111 }], stockRules: [{ opts: [], sku: 'SKU-1', stock: 5 }],
    weightRules: [{ opts: [], grams: 600 }], ...extra,
  }
}
const create = async (input: ProductInput) => {
  const response = await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: input })
  expect(response.status).toBe(201)
  return response.json<Product>()
}
const buyer = { email: 'budi@example.com', name: 'Budi', phone: '0812 3456 7890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221', dropshipper: null, note: '', newsletter: false }
const checkout = (body: Record<string, unknown>, ip = '203.0.113.7') => call('/api/shopkit/checkout', { method: 'POST', body, ip })
const preview = async (lines: unknown, district: string | null = buyer.district) =>
  (await call('/api/shopkit/checkout/preview', { method: 'POST', body: { lines, district } })).json<CheckoutPreview>()

describe('checkout', () => {
  it('creates an order in one write: prices, shipping, kode unik, number, stock, and an invoice link', async () => {
    const kaos = await create(product('Kaos', 85_000))
    const lines = [{ code: kaos.code, combo: [], qty: 2 }]
    const before = await preview(lines)
    expect(before.cart).toMatchObject({ subtotal: 170_000, grams: 1200, ready: true })
    expect(before.options.map((o) => [o.name, o.cost])).toEqual([['Kurir Kota', 30_000], ['Ekspedisi Luar Pulau', null]])
    expect(before.payments).toEqual({ transfer: true, online: false, cod: false, codNote: '', uniqueCode: 'add' })

    const response = await checkout({ ...buyer, lines, shipping: `courier:${kurir.id}`, payment: 'transfer', expectedTotal: 200_000 })
    expect(response.status).toBe(201)
    const created = await response.json<OrderCreated>()
    expect(created.url).toBe(`/invoice/${created.number}?s=${created.secret}`)

    const invoice = await (await call(`/api/shopkit/invoice/${created.number}?s=${created.secret}`)).json<StoreInvoice>()
    expect(invoice).toMatchObject({
      number: created.number, paymentStatus: 'unpaid', shippingStatus: 'unshipped', subtotal: 170_000, shippingCost: 30_000,
      shippingName: 'Kurir Kota', paymentMethod: 'transfer', name: 'Budi', regionLabel: 'Karang Pilang, Kota Surabaya, Jawa Timur',
      items: [{ name: 'Kaos', variant: '', qty: 2, price: 85_000, subtotal: 170_000 }], accounts: [{ bank: 'BCA', number: '1234567890' }],
    })
    expect(invoice.uniqueCode).toBeGreaterThanOrEqual(1)
    expect(invoice.total).toBe(200_000 + invoice.uniqueCode)
    expect(JSON.stringify(invoice)).not.toMatch(/31111|"cost"|SKU-1/)
    expect((await call(`/api/shopkit/invoice/${created.number}?s=salah`)).status).toBe(404)
    expect((await call(`/invoice/${created.number}?s=${created.secret}`)).status).toBe(200)

    // "Kurangi stok ketika" is Checkout by default: stock went down, with its history.
    const stock = await (await call(`/api/admin/shopkit/products/${kaos.code}`, { cookie: admin })).json<Product>()
    expect(stock.stockRules[0]!.stock).toBe(3)
    const history = await (await call('/api/admin/shopkit/stock-history', { cookie: admin })).json<{ items: { reason: string; change: number; ref: string }[] }>()
    expect(history.items[0]).toMatchObject({ reason: 'checkout', change: -2, ref: created.number })
  })

  it('lets one of two buyers racing for the last unit win; the other gets stok habis', async () => {
    const kaos = await create(product('Kaos', 85_000, { stockRules: [{ opts: [], sku: '', stock: 1 }] }))
    const body = { ...buyer, lines: [{ code: kaos.code, combo: [], qty: 1 }], shipping: `courier:${kurir.id}`, payment: 'transfer', expectedTotal: 100_000 }
    const results = await Promise.all([checkout(body, '203.0.113.1'), checkout(body, '203.0.113.2')])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    const lost = await results.find((r) => r.status === 409)!.json<{ error: string; cart: { lines: { message: string }[] } }>()
    expect(lost.error).toBe('Ada produk yang stoknya habis atau berubah. Periksa keranjangmu.')
    expect(lost.cart.lines[0]!.message).toBe('Stok habis.')
    const stock = await (await call(`/api/admin/shopkit/products/${kaos.code}`, { cookie: admin })).json<Product>()
    expect(stock.stockRules[0]!.stock).toBe(0)
  })

  it('refuses a total the buyer did not see, a courier that does not go there, and a method that is off', async () => {
    const kaos = await create(product('Kaos', 85_000))
    const base = { ...buyer, lines: [{ code: kaos.code, combo: [], qty: 1 }], shipping: `courier:${kurir.id}`, payment: 'transfer', expectedTotal: 100_000 }
    const changed = await checkout({ ...base, expectedTotal: 95_000 })
    expect(changed.status).toBe(409)
    expect(await changed.json()).toMatchObject({ error: 'Harga atau ongkos kirim berubah. Periksa lagi sebelum membuat pesanan.' })
    const far = await checkout({ ...base, district: '11.01.01', postalCode: '' })
    expect(far.status).toBe(422)
    expect(await far.json()).toEqual({ errors: { shipping: 'Pilih metode pengiriman yang tersedia untuk alamat ini.' } })
    expect(await (await checkout({ ...base, payment: 'cod' })).json()).toEqual({ errors: { payment: 'Pilih metode pembayaran yang tersedia.' } })
    expect(await (await checkout({ ...base, shipping: 'pickup' })).json()).toEqual({ errors: { shipping: 'Pilih metode pengiriman yang tersedia untuk alamat ini.' } })
    const missing = await checkout({ ...base, email: 'bukan-email', name: '', phone: '12' })
    expect(Object.keys((await missing.json<{ errors: Record<string, string> }>()).errors).sort()).toEqual(['email', 'name', 'phone'])
    expect(await (await checkout({ ...base, district: '35.99.99', postalCode: '99999' })).json()).toEqual({ errors: { district: 'Pilih kecamatan dari daftar.' } })
    expect((await checkout({ ...base, district: '35.78.01', postalCode: '12345' })).status).toBe(422)
  })

  it('handles Dihitung oleh Staf, Ambil di Toko with Bayar di Tempat, and keeps kode unik distinct', async () => {
    const kaos = await create(product('Kaos', 85_000, { stockRules: [{ opts: [], sku: '', stock: 50 }] }))
    const lines = [{ code: kaos.code, combo: [], qty: 1 }]
    await call('/api/admin/shopkit/shipping', { method: 'PUT', cookie: admin, body: { weightRounding: 'ceil', pickup: true, pickupNote: '' } })
    const payment = await (await call('/api/admin/shopkit/payment', { cookie: admin })).json<Record<string, unknown>>()
    await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body: { ...payment, cod: true, uniqueCodeMax: 2 } })
    const staff = await (await checkout({ ...buyer, lines, shipping: `courier:${staffCourier.id}`, payment: 'transfer', expectedTotal: 85_000 })).json<OrderCreated>()
    const waiting = await (await call(`/api/shopkit/invoice/${staff.number}?s=${staff.secret}`)).json<StoreInvoice>()
    expect(waiting).toMatchObject({ paymentStatus: 'awaiting_shipping_cost', shippingCost: null, total: null })

    const cod = await (await checkout({ ...buyer, lines, shipping: 'pickup', payment: 'cod', expectedTotal: 85_000 })).json<OrderCreated>()
    expect(await (await call(`/api/shopkit/invoice/${cod.number}?s=${cod.secret}`)).json()).toMatchObject({ paymentStatus: 'cod', uniqueCode: 0, total: 85_000, shippingName: 'Ambil di Toko', shippingCost: 0 })

    const codes = []
    for (let i = 0; i < 2; i++) {
      const order = await (await checkout({ ...buyer, lines, shipping: 'pickup', payment: 'transfer', expectedTotal: 85_000 })).json<OrderCreated>()
      codes.push((await (await call(`/api/shopkit/invoice/${order.number}?s=${order.secret}`)).json<StoreInvoice>()).uniqueCode)
    }
    // The staff order holds one of the two codes; the two new orders get the other and then none.
    expect(new Set([waiting.uniqueCode, ...codes]).size).toBe(3)
    expect(codes.at(-1)).toBe(0)
  })

  it('limits checkouts per visitor', async () => {
    const kaos = await create(product('Kaos', 1_000, { trackStock: false, stockRules: [] }))
    const body = { ...buyer, lines: [{ code: kaos.code, combo: [], qty: 1 }], shipping: `courier:${kurir.id}`, payment: 'transfer', expectedTotal: 16_000 }
    for (let i = 0; i < 10; i++) expect((await checkout(body, '198.51.100.9')).status).toBe(201)
    expect((await checkout(body, '198.51.100.9')).status).toBe(429)
    expect((await checkout(body, '198.51.100.10')).status).toBe(201)
  })
})
