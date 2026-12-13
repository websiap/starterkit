import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { ListPage } from '@/features/list/contract'
import type { Customer, CustomerInput } from './customer'
import type { Product, StockHistoryRow } from './contract'
import { emptyDraft, type DraftDetail, type DraftInput, type DraftRow, type DraftSaved } from './draft'
import type { AdminOrder } from './order'
import type { ShippingOption } from './shipping'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/drafts'
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))
const create = (input: DraftInput) => call(API, { method: 'POST', cookie: admin, body: input })
const get = async (number: string) => (await call(`${API}/${number}`, { cookie: admin })).json<DraftDetail>()
const finalize = (number: string, body: Record<string, unknown>) => call(`${API}/${number}/finalize`, { method: 'POST', cookie: admin, body })
const order = async (number: string) => (await call(`/api/admin/shopkit/orders/${number}`, { cookie: admin })).json<AdminOrder>()
const stockOf = async (code: string) => (await (await call(`/api/admin/shopkit/products/${code}`, { cookie: admin })).json<Product>()).stockRules[0]!.stock
const customer = async () => (await (await call('/api/admin/shopkit/customers', { method: 'POST', cookie: admin, body: {
  firstName: 'Siti', lastName: 'Aminah', email: 'siti@example.com', phone: '0813 2222 1111', newsletter: false, type: 'manual', tags: [], notes: '', resellerGroupId: null,
  addresses: [{ id: null, name: 'Siti Aminah', phone: '0813 2222 1111', district: '35.78.01', address: 'Jl. Melati 2', postalCode: '60221' }],
} satisfies CustomerInput })).json<Customer>())

describe('draft orders', () => {
  it('saves an unfinished draft, lists it, and edits it', async () => {
    const { product } = await readyStore(admin, 10)
    expect((await create({ ...emptyDraft(), items: [{ code: product.code, combo: [], qty: 0, price: null }] })).status).toBe(422)
    const created = await create({ ...emptyDraft(), items: [{ code: product.code, combo: [], qty: 2, price: null }] })
    expect(created.status).toBe(201)
    const { number } = await created.json<{ number: string }>()
    expect(number).toMatch(/^DR\d{6}01$/)
    expect(await get(number)).toMatchObject({ lines: [{ name: product.name, unitPrice: 50_000, qty: 2 }], subtotal: 100_000, total: null })

    const saved = await call(`${API}/${number}`, { method: 'PUT', cookie: admin, body: { ...emptyDraft(), name: 'Siti', items: [{ code: product.code, combo: [], qty: 1, price: 45_000 }], pickup: true } })
    expect(saved.status).toBe(200)
    expect(await get(number)).toMatchObject({ subtotal: 45_000, total: 45_000 })
    const list = await (await call(API, { cookie: admin })).json<DraftRow[]>()
    expect(list).toMatchObject([{ number, name: 'Siti', items: 1, total: 45_000, actor: 'owner' }])
    expect((await (await create(emptyDraft())).json<{ number: string }>()).number).toMatch(/02$/)
  })

  it('Tetapkan Order: a draft for a customer, with the computed rate, becomes the next order', async () => {
    const { product, courier } = await readyStore(admin, 10)
    await inMain((sql) => putSetting(sql, 'shopkit.invoicePrefix', 'TK-', null))
    const siti = await customer()
    const quote = await (await call('/api/admin/shopkit/shipping/quote?district=35.78.01&grams=400', { cookie: admin })).json<ShippingOption[]>()
    const rate = quote.find((o) => o.courierId === courier.id)!
    const input: DraftInput = { ...emptyDraft(), customer: siti.code, name: 'Siti Aminah', phone: '0813 2222 1111', email: 'siti@example.com',
      district: '35.78.01', address: 'Jl. Melati 2', postalCode: '60221', items: [{ code: product.code, combo: [], qty: 2, price: null }],
      shippingName: rate.name, shippingCost: rate.cost, shippingEstimate: rate.estimate, courierId: courier.id, staffNote: 'Pesan lewat telepon' }
    const { number } = await (await create(input)).json<{ number: string }>()

    expect((await finalize(number, { email: 'siti@example.com', phone: '', reduceStock: true, sendEmail: false })).status).toBe(422)
    const done = await finalize(number, { email: 'siti@example.com', phone: '0813 2222 1111', reduceStock: true, sendEmail: false })
    expect(done.status).toBe(201)
    const { number: orderNumber } = await done.json<{ number: string }>()
    expect(orderNumber).toMatch(/^TK-/)
    const o = await order(orderNumber)
    expect(o).toMatchObject({ paymentStatus: 'unpaid', stockStatus: 'reduced', subtotal: 100_000, staffNote: 'Pesan lewat telepon',
      shipping: { name: rate.name, cost: 10_000 }, customer: { code: siti.code }, expiresAt: expect.any(Number) })
    expect(o.total).toBe(110_000 + o.uniqueCode)
    expect(o.events[0]).toMatchObject({ type: 'created', detail: `Dari draft ${number}`, actor: 'owner' })
    expect(await stockOf(product.code)).toBe(8)
    const history = await (await call('/api/admin/shopkit/stock-history', { cookie: admin })).json<ListPage<StockHistoryRow>>()
    expect(history.items[0]).toMatchObject({ change: -2, ref: orderNumber })
    expect((await call(`${API}/${number}`, { cookie: admin })).status).toBe(404) // the draft is gone
  })

  it('without Kurangi stok, as COD, Ambil di Toko, with a set date and no expiry', async () => {
    const { product } = await readyStore(admin, 1)
    const when = Date.UTC(2026, 11, 1, 3)
    const { number } = await (await create({ ...emptyDraft(), name: 'Andi', phone: '0812 1111 2222', pickup: true, payment: 'cod', orderDate: when,
      items: [{ code: product.code, combo: [], qty: 3, price: null }] })).json<{ number: string }>()
    expect((await finalize(number, { email: '', phone: '0812 1111 2222', reduceStock: true })).status).toBe(422) // only 1 in stock
    const done = await finalize(number, { email: '', phone: '0812 1111 2222', reduceStock: false })
    expect(done.status).toBe(201)
    const o = await order((await done.json<{ number: string }>()).number)
    expect(o).toMatchObject({ paymentStatus: 'cod', stockStatus: 'not_reduced', createdAt: when, expiresAt: null, total: 150_000, shipping: { pickup: true } })
    expect(await stockOf(product.code)).toBe(1)
  })

  it('deletes a draft', async () => {
    const { number } = await (await create(emptyDraft())).json<{ number: string }>()
    expect((await call(`${API}/${number}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${number}`, { method: 'DELETE', cookie: admin })).status).toBe(404)
  })

  it("prices a reseller customer's draft at the group price, as checkout does", async () => {
    const agen = await (await call('/api/admin/shopkit/resellers', { method: 'POST', cookie: admin, body: { name: 'Agen', notes: '' } })).json<{ id: number }>()
    const { product } = await readyStore(admin, 10, { wholesale: true, resellerRules: [{ groupId: agen.id, opts: [], minQty: 1, price: 40_000 }] })
    const member = await (await call('/api/admin/shopkit/customers', { method: 'POST', cookie: admin, body: {
      firstName: 'Agen', lastName: 'Satu', email: 'agen@example.com', phone: '0813 2222 1111', newsletter: false, type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: agen.id,
    } satisfies CustomerInput })).json<Customer>()
    const saved = await (await create({ ...emptyDraft(), customer: member.code, name: 'Agen Satu', phone: '0813 2222 1111', pickup: true,
      items: [{ code: product.code, combo: [], qty: 2, price: null }] })).json<DraftSaved>()
    expect(saved.unitPrices).toEqual([40_000])
    expect(await get(saved.number)).toMatchObject({ subtotal: 80_000, total: 80_000 })
    const done = await finalize(saved.number, { email: '', phone: '0813 2222 1111', reduceStock: false })
    const o = await order((await done.json<{ number: string }>()).number)
    expect(o.items[0]).toMatchObject({ price: 40_000, compareAt: 50_000 })
    expect(o.subtotal).toBe(80_000)
  })

  it('Duplikat copies an order into a new draft: items, buyer, address, shipping, payment; changed prices stay', async () => {
    const { order: place, product } = await readyStore(admin, 10)
    const placed = await place(2)
    const source = await order(placed.number)
    await call(`/api/admin/shopkit/orders/${placed.number}`, { method: 'PUT', cookie: admin, body: {
      items: [{ position: 0, qty: 2, price: 45_000 }], name: source.buyer.name, phone: source.buyer.phone, email: source.buyer.email, pickup: false,
      district: source.address!.district, address: source.address!.line, postalCode: source.address!.postalCode,
      shippingName: source.shipping.name, shippingCost: source.shipping.cost, shippingEstimate: source.shipping.estimate, dropshipper: null } })
    expect((await call('/api/admin/shopkit/orders/TB-0/duplicate', { method: 'POST', cookie: admin })).status).toBe(404)
    const copied = await call(`/api/admin/shopkit/orders/${placed.number}/duplicate`, { method: 'POST', cookie: admin })
    expect(copied.status).toBe(201)
    const { number } = await copied.json<{ number: string }>()
    const draft = await get(number)
    expect(draft.input).toMatchObject({ name: 'Budi', email: 'budi@example.com', phone: '0812 3456 7890', district: '35.78.01', address: 'Jl. Mawar 1',
      pickup: false, shippingName: 'Kurir Kota', shippingCost: 10_000, payment: 'transfer', courierId: expect.any(Number), customer: expect.stringMatching(/^C-/),
      items: [{ code: product.code, combo: [], qty: 2, price: 45_000 }] })
    expect(draft.total).toBe(100_000)
    // The order itself is untouched.
    expect((await order(placed.number)).paymentStatus).toBe('unpaid')
    const plain = await place(1, '203.0.113.51')
    const again = await (await call(`/api/admin/shopkit/orders/${plain.number}/duplicate`, { method: 'POST', cookie: admin })).json<{ number: string; skipped: number }>()
    expect(again.skipped).toBe(0)
    expect((await get(again.number)).input.items).toEqual([{ code: product.code, combo: [], qty: 1, price: null }]) // the normal price: no override
  })
})
