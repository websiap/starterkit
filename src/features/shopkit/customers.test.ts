import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AdminOrder, OrderCreated } from './order'
import type { Customer, CustomerInput, CustomerSummary } from './customer'
import { BUYER, readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const API = '/api/admin/shopkit/customers'
const list = async (query = '') => (await call(`${API}${query ? `?${query}` : ''}`, { cookie: admin })).json<ListPage<CustomerSummary>>()
const get = async (code: string) => (await call(`${API}/${code}`, { cookie: admin })).json<Customer>()
const input = (patch: Partial<CustomerInput> = {}): CustomerInput => ({
  firstName: 'Siti', lastName: 'Aminah', email: 'siti@example.com', phone: '0813 2222 1111', newsletter: false, type: 'manual', tags: ['grosir'], notes: '', resellerGroupId: null,
  addresses: [{ id: null, name: 'Siti Aminah', phone: '0813 2222 1111', district: '35.78.01', address: 'Jl. Melati 2', postalCode: '60221' }], ...patch,
})

describe('customers (staff)', () => {
  it('needs a staff session', async () => {
    expect((await call(API)).status).toBe(401)
  })

  it('adds, edits, lists, and deletes a manual customer', async () => {
    await readyStore(admin, 1) // region data for the address
    const created = await call(API, { method: 'POST', cookie: admin, body: input() })
    expect(created.status).toBe(201)
    const customer = await created.json<Customer>()
    expect(customer).toMatchObject({ code: expect.stringMatching(/^C-[A-Za-z0-9]{5}$/), firstName: 'Siti', type: 'manual', tags: ['grosir'], orderCount: 0, totalSpent: 0 })
    expect(customer.addresses).toMatchObject([{ id: expect.any(Number), region: expect.stringContaining('Karang Pilang'), address: 'Jl. Melati 2' }])

    expect((await call(API, { method: 'POST', cookie: admin, body: input({ email: 'SITI@example.com' }) })).status).toBe(422)
    expect((await call(API, { method: 'POST', cookie: admin, body: input({ firstName: '', email: 'bad' }) })).status).toBe(422)
    expect((await call(API, { method: 'POST', cookie: admin, body: input({ email: '', phone: '', addresses: [] }) })).status).toBe(201) // email is optional for manual customers

    const id = customer.addresses[0]!.id
    const saved = await call(`${API}/${customer.code}`, { method: 'PUT', cookie: admin, body: input({ lastName: 'A.', addresses: [{ id, name: 'Siti', phone: '0813 2222 1111', district: '35.78.01', address: 'Jl. Melati 3', postalCode: '' }] }) })
    expect(saved.status).toBe(200)
    expect(await get(customer.code)).toMatchObject({ lastName: 'A.', addresses: [{ id, address: 'Jl. Melati 3' }] })

    const page = await list('q=siti%40example')
    expect(page.items.map((c) => c.code)).toEqual([customer.code])
    expect(page.items[0]).toMatchObject({ name: 'Siti A.', email: 'siti@example.com', type: 'manual' })
    expect((await list('type=guest')).total).toBe(0)

    expect((await call(`${API}/${customer.code}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await call(`${API}/${customer.code}`, { cookie: admin })).status).toBe(404)
  })

  it('makes a Tamu customer from a guest checkout and links later orders by email', async () => {
    const store = await readyStore(admin, 20)
    const first = await store.order(1)
    const page = await list('type=guest')
    expect(page.total).toBe(1)
    const guest = await get(page.items[0]!.code)
    expect(guest).toMatchObject({ firstName: 'Budi', email: 'budi@example.com', phone: BUYER.phone, type: 'guest', orderCount: 1, totalSpent: 0 })
    expect(guest.addresses).toMatchObject([{ address: 'Jl. Mawar 1', postalCode: '60221' }])

    const second = await store.order(2)
    await call(`/api/admin/shopkit/orders/${second.number}/payment`, { method: 'POST', cookie: admin, body: { action: 'paid' } })
    const again = await get(guest.code)
    expect(again).toMatchObject({ orderCount: 2, totalSpent: (await detail(second)).total })
    expect(again.addresses).toHaveLength(1) // the same address is not saved twice
    expect(again.orders.map((o) => o.number)).toEqual([second.number, first.number])
    expect((await detail(first)).customer).toMatchObject({ code: guest.code, name: 'Budi', type: 'guest' })

    // Deleting a customer keeps its orders.
    await call(`${API}/${guest.code}`, { method: 'DELETE', cookie: admin })
    expect((await detail(first)).customer).toBeNull()
  })
})

const detail = async (o: OrderCreated) => (await call(`/api/admin/shopkit/orders/${o.number}`, { cookie: admin })).json<AdminOrder>()

describe('Login Sebagai Pelanggan and Ubah Password (staff)', () => {
  it('signs staff in on the storefront as the customer, for two hours, and records it', async () => {
    const created = await (await call(API, { method: 'POST', cookie: admin, body: input({ addresses: [] }) })).json<Customer>()
    const response = await call(`${API}/${created.code}/login-as`, { method: 'POST', cookie: admin })
    expect(response.status).toBe(200)
    const cookie = (response.headers.get('Set-Cookie') ?? '').split(';')[0]!
    expect(response.headers.get('Set-Cookie')).toMatch(/Max-Age=7200/)
    const account = await (await call('/api/shopkit/account', { cookie })).json<{ account: { email: string; asStaff: boolean } | null }>()
    expect(account.account).toMatchObject({ email: 'siti@example.com', asStaff: true })
    expect((await get(created.code)).events).toMatchObject([{ type: 'login_as', actor: expect.stringContaining('owner') }])
    expect((await call(`${API}/C-zzzzz/login-as`, { method: 'POST', cookie: admin })).status).toBe(404)
  })

  it('sets a password, which makes the customer Bisa Login and ends its sessions', async () => {
    const created = await (await call(API, { method: 'POST', cookie: admin, body: input({ addresses: [] }) })).json<Customer>()
    const session = (await call(`${API}/${created.code}/login-as`, { method: 'POST', cookie: admin })).headers.get('Set-Cookie')!.split(';')[0]!
    expect((await call(`${API}/${created.code}/password`, { method: 'PUT', cookie: admin, body: { password: 'pendek' } })).status).toBe(422)
    expect((await call(`${API}/${created.code}/password`, { method: 'PUT', cookie: admin, body: { password: 'Sandi-Baru-789' } })).status).toBe(200)
    expect(await get(created.code)).toMatchObject({ type: 'login', events: [{ type: 'password_set' }, { type: 'login_as' }] })
    expect((await (await call('/api/shopkit/account', { cookie: session })).json<{ account: unknown }>()).account).toBeNull()
    expect((await call('/api/shopkit/account/login', { method: 'POST', body: { email: 'siti@example.com', password: 'Sandi-Baru-789' } })).status).toBe(200)

    const noEmail = await (await call(API, { method: 'POST', cookie: admin, body: input({ email: '', addresses: [] }) })).json<Customer>()
    expect((await call(`${API}/${noEmail.code}/password`, { method: 'PUT', cookie: admin, body: { password: 'Sandi-Baru-789' } })).status).toBe(422)
  })
})
