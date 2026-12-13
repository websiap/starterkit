import { beforeEach, describe, expect, it } from 'vitest'
import type { Product } from './contract'
import type { Customer, CustomerInput, ResellerGroup } from './customer'
import type { AdminOrder } from './order'
import { productInput, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const GROUPS = '/api/admin/shopkit/resellers'
const addGroup = async (name: string) => (await call(GROUPS, { method: 'POST', cookie: admin, body: { name, notes: '' } })).json<ResellerGroup>()
const cookieOf = (response: Response) => (response.headers.get('Set-Cookie') ?? '').split(';')[0]!
const customer = (patch: Partial<CustomerInput> = {}): CustomerInput => ({
  firstName: 'Agen', lastName: 'Satu', email: 'agen@example.com', phone: '', newsletter: false, type: 'manual', tags: [], notes: '', addresses: [], resellerGroupId: null, ...patch,
})

describe('reseller groups', () => {
  it('adds, renames, lists, and deletes groups; a deleted group leaves its members and products', async () => {
    const created = await call(GROUPS, { method: 'POST', cookie: admin, body: { name: 'Agen', notes: 'Grosir kota' } })
    expect(created.status).toBe(201)
    const agen = await created.json<ResellerGroup>()
    expect((await call(GROUPS, { method: 'POST', cookie: admin, body: { name: 'agen', notes: '' } })).status).toBe(422)
    expect((await call(GROUPS, { method: 'POST', cookie: admin, body: { name: '', notes: '' } })).status).toBe(422)
    expect((await call(`${GROUPS}/${agen.id}`, { method: 'PUT', cookie: admin, body: { name: 'Agen Besar', notes: '' } })).status).toBe(200)

    const member = await (await call('/api/admin/shopkit/customers', { method: 'POST', cookie: admin, body: customer({ resellerGroupId: agen.id }) })).json<Customer>()
    expect(member.resellerGroup).toEqual({ id: agen.id, name: 'Agen Besar' })
    expect((await call('/api/admin/shopkit/customers', { method: 'POST', cookie: admin, body: customer({ email: 'x@example.com', resellerGroupId: 9999 }) })).status).toBe(422)
    expect(await (await call(GROUPS, { cookie: admin })).json()).toMatchObject([{ id: agen.id, name: 'Agen Besar', members: 1 }])

    expect((await call(`${GROUPS}/${agen.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await (await call(`/api/admin/shopkit/customers/${member.code}`, { cookie: admin })).json<Customer>()).resellerGroup).toBeNull()
  })
})

describe('reseller prices', () => {
  it('members pay their group price on the product page, in the cart, and in the order; others pay the normal price', async () => {
    const agen = await addGroup('Agen')
    const store = await readyStore(admin, 50, {
      wholesale: true,
      resellerRules: [{ groupId: agen.id, opts: [], minQty: 1, price: 40_000 }, { groupId: agen.id, opts: [], minQty: 10, price: 35_000 }],
    })
    const saved = await (await call(`/api/admin/shopkit/products/${store.product.code}`, { cookie: admin })).json<Product>()
    expect(saved.resellerRules).toEqual([{ groupId: agen.id, opts: [], minQty: 1, price: 40_000 }, { groupId: agen.id, opts: [], minQty: 10, price: 35_000 }])

    // A member signs in (staff set the group and a password).
    const member = await (await call('/api/admin/shopkit/customers', { method: 'POST', cookie: admin, body: customer({ email: 'budi@example.com', resellerGroupId: agen.id }) })).json<Customer>()
    await call(`/api/admin/shopkit/customers/${member.code}/password`, { method: 'PUT', cookie: admin, body: { password: 'Agen-Rahasia-1' } })
    const cookie = cookieOf(await call('/api/shopkit/account/login', { method: 'POST', body: { email: 'budi@example.com', password: 'Agen-Rahasia-1' } }))

    const page = await call(`/produk/${store.product.slug}`, { cookie })
    expect(await page.text()).toContain('"resellerRules":[{"opts":[],"minQty":1,"price":40000},{"opts":[],"minQty":10,"price":35000}]')
    expect(await (await call(`/produk/${store.product.slug}`)).text()).toContain('"resellerRules":[]')

    const lines = [{ code: store.product.code, combo: [], qty: 10 }]
    const priced = async (c?: string) => (await call('/api/shopkit/cart', { method: 'POST', cookie: c, body: { lines } })).json<{ subtotal: number; lines: { price: number; compareAt: number | null }[] }>()
    expect(await priced(cookie)).toMatchObject({ subtotal: 350_000, lines: [{ price: 35_000, compareAt: 50_000 }] })
    expect((await priced()).subtotal).toBe(500_000)

    const placed = await store.order(2, undefined, cookie, 40_000)
    const order = await (await call(`/api/admin/shopkit/orders/${placed.number}`, { cookie: admin })).json<AdminOrder>()
    expect(order.items).toMatchObject([{ price: 40_000, qty: 2 }])
    expect(order.subtotal).toBe(80_000)
  })

  it('refuses a rule for an unknown group', async () => {
    const response = await call('/api/admin/shopkit/products', { method: 'POST', cookie: admin, body: productInput(5, { resellerRules: [{ groupId: 777, opts: [], minQty: 1, price: 1 }] }) })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ errors: { resellerRules: expect.any(String) } })
  })
})

