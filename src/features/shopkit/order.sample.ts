// A store ready to take orders, for tests: region data, one courier, one bank account, one product with stock.
import { vi } from 'vitest'
import type { Product, ProductInput } from './contract'
import type { OrderCreated } from './order'
import type { Courier } from './shipping'
import { upstream } from './region-data.sample'
import { call } from '../../../tests/helpers'

export const BUYER = { email: 'budi@example.com', name: 'Budi', phone: '0812 3456 7890', district: '35.78.01', address: 'Jl. Mawar 1', postalCode: '60221', dropshipper: null, note: '', newsletter: false }

/** A simple product form: one price, one stock, 500 g. */
export const productInput = (stock: number, extra: Partial<ProductInput> = {}): ProductInput => ({
    name: 'Kaos', description: '', visibility: 'public', categoryId: null, tags: [], images: [], minQty: 1, maxQty: null, trackStock: true, allowBackorder: false,
    length: null, width: null, height: null, varyPrice: false, varyStock: false, varyWeight: false, wholesale: false, slug: '', seoTitle: '', seoDescription: '',
    seoHidden: false, groups: [], resellerRules: [], priceRules: [{ opts: [], minQty: 1, price: 50_000, compareAt: null, cost: null }], stockRules: [{ opts: [], sku: '', stock }],
    weightRules: [{ opts: [], grams: 500 }], ...extra,
})

export async function readyStore(admin: string, stock = 5, extra: Partial<ProductInput> = {}) {
  upstream()
  await call('/api/admin/shopkit/regions/sync', { method: 'POST', cookie: admin })
  vi.restoreAllMocks()
  const courier = await (await call('/api/admin/shopkit/couriers', { method: 'POST', cookie: admin, body: {
    name: 'Kurir Kota', mode: 'checkout', note: '', image: null, hidden: false, rates: [{ region: '', kind: 'flat', price: 10_000, estimate: '' }],
  } })).json<Courier>()
  await call('/api/admin/shopkit/payment', { method: 'PUT', cookie: admin, body: {
    bankTransfer: true, instructions: '', uniqueCode: 'add', uniqueCodeMax: 999,
    accounts: [{ id: null, bank: 'BCA', name: 'Toko Berkah', number: '1234567890' }], cod: false, codNote: '',
  } })
  const product = await (await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(stock, extra) })).json<Product>()
  const order = async (qty = 1, ip = '203.0.113.50', cookie?: string, price = 50_000) => {
    const response = await call('/api/shopkit/checkout', { method: 'POST', ip, cookie, body: {
      ...BUYER, lines: [{ code: product.code, combo: [], qty }], shipping: `courier:${courier.id}`, payment: 'transfer', expectedTotal: price * qty + 10_000,
    } })
    if (response.status !== 201) throw new Error(`checkout ${response.status}: ${await response.text()}`)
    return response.json<OrderCreated>()
  }
  return { courier, product, order }
}
