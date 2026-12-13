import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { putSetting } from '@/features/settings/server'
import type { Account } from './customer'
import { readyStore } from './order.sample'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const API = '/api/shopkit/account'
const PASSWORD = 'Rahasia-Toko-123'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const cookieOf = (response: Response) => (response.headers.get('Set-Cookie') ?? '').split(';')[0]!
const signup = (body: Record<string, unknown>, ip = '203.0.113.5') => call(`${API}/signup`, { method: 'POST', ip, body: { name: 'Rina Wati', email: 'rina@example.com', password: PASSWORD, newsletter: true, ...body } })
const login = (email: string, password: string, ip = '203.0.113.5') => call(`${API}/login`, { method: 'POST', ip, body: { email, password } })
const account = async (cookie: string) => (await call(API, { cookie })).json<{ account: Account | null }>()
const inMain = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_i, state) => fn(state.storage.sql))

describe('customer accounts', () => {
  it('signs up, sees its account, signs out, and signs in again', async () => {
    const created = await signup({})
    expect(created.status).toBe(201)
    const cookie = cookieOf(created)
    expect(cookie).toMatch(/_customer=[a-f0-9]{64}$/)
    expect((await account(cookie)).account).toMatchObject({ firstName: 'Rina', lastName: 'Wati', email: 'rina@example.com', newsletter: true, addresses: [], orders: [] })
    expect((await account('')).account).toBeNull()

    const list = await (await call('/api/admin/shopkit/customers?type=login', { cookie: admin })).json<{ total: number }>()
    expect(list.total).toBe(1)

    expect((await signup({ name: 'Lain' })).status).toBe(422) // email taken
    expect((await signup({ email: 'x@example.com', password: 'pendek' })).status).toBe(422)

    expect((await call(`${API}/logout`, { method: 'POST', cookie })).status).toBe(200)
    expect((await account(cookie)).account).toBeNull()

    expect((await login('rina@example.com', 'Salah-Password-123')).status).toBe(401)
    const again = await login('RINA@example.com', PASSWORD)
    expect(again.status).toBe(200)
    expect((await account(cookieOf(again))).account?.email).toBe('rina@example.com')
  })

  it('limits wrong passwords per email', async () => {
    await signup({})
    for (let i = 0; i < 5; i++) expect((await login('rina@example.com', 'Salah-Password-123', `203.0.113.${10 + i}`)).status).toBe(401)
    expect((await login('rina@example.com', PASSWORD, '203.0.113.99')).status).toBe(429)
  })

  it('a Tamu email cannot sign up, but gets a password through Lupa Password', async () => {
    const store = await readyStore(admin, 5)
    const placed = await store.order(1)
    expect((await signup({ email: 'budi@example.com' })).status).toBe(422)

    // Mail is off: the page says so instead of pretending.
    expect((await call(`${API}/forgot`, { method: 'POST', body: { email: 'budi@example.com' } })).status).toBe(503)
    await inMain((sql) => {
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.toko.id', 'mail.fromAddress': 'noreply@toko.id', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    })
    const asked = await call(`${API}/forgot`, { method: 'POST', body: { email: 'budi@example.com' } })
    expect(await asked.json()).toEqual({ ok: true })
    expect(await (await call(`${API}/forgot`, { method: 'POST', body: { email: 'nobody@example.com' } })).json()).toEqual({ ok: true }) // same answer
    const mail = await inMain((sql) => sql.exec<{ to_address: string; text_body: string }>('SELECT to_address, text_body FROM mail_outbox').toArray())
    expect(mail.map((m) => m.to_address)).toEqual(['budi@example.com'])
    const token = /\/akun\/reset\?token=([a-f0-9]{64})/.exec(mail[0]!.text_body)![1]!

    expect((await call(`${API}/reset`, { method: 'POST', body: { token: '0'.repeat(64), password: PASSWORD } })).status).toBe(400)
    const reset = await call(`${API}/reset`, { method: 'POST', body: { token, password: PASSWORD } })
    expect(reset.status).toBe(200)
    const mine = (await account(cookieOf(reset))).account!
    expect(mine).toMatchObject({ email: 'budi@example.com', type: 'login' })
    expect(mine.orders).toMatchObject([{ number: placed.number, url: expect.stringContaining(`/invoice/${placed.number}?s=`) }])
    expect((await call(`${API}/reset`, { method: 'POST', body: { token, password: PASSWORD } })).status).toBe(400) // used
  })

  it('updates the profile and addresses, and changes the password', async () => {
    await readyStore(admin, 1)
    const cookie = cookieOf(await signup({}))
    const other = cookieOf(await login('rina@example.com', PASSWORD, '203.0.113.6'))
    const saved = await call(API, { method: 'PUT', cookie, body: { firstName: 'Rina', lastName: 'W.', phone: '0816 4444 5555', newsletter: false,
      addresses: [{ id: null, name: 'Rina', phone: '0816 4444 5555', district: '35.78.01', address: 'Jl. Anggrek 3', postalCode: '60221' }] } })
    expect(saved.status).toBe(200)
    expect((await account(cookie)).account).toMatchObject({ lastName: 'W.', phone: '0816 4444 5555', newsletter: false, email: 'rina@example.com', addresses: [{ address: 'Jl. Anggrek 3' }] })

    expect((await call(`${API}/password`, { method: 'POST', cookie, body: { current: 'Salah-Password-123', password: 'Baru-Rahasia-456' } })).status).toBe(422)
    expect((await call(`${API}/password`, { method: 'POST', cookie, body: { current: PASSWORD, password: 'Baru-Rahasia-456' } })).status).toBe(200)
    expect((await account(cookie)).account).not.toBeNull() // this session stays
    expect((await account(other)).account).toBeNull() // the others end
    expect((await login('rina@example.com', 'Baru-Rahasia-456')).status).toBe(200)
  })

  it('links a signed-in checkout to the customer', async () => {
    const store = await readyStore(admin, 5)
    const cookie = cookieOf(await signup({ email: 'lain@example.com' }))
    const placed = await store.order(1, undefined, cookie) // the buyer's email differs from the account's
    expect((await account(cookie)).account!.orders.map((o) => o.number)).toEqual([placed.number])
  })
})
