import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser, UserStats } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { ORIGIN, PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'

type Page = ListPage<AuthUser>
const NEW_PASSWORD = 'Permanent-member-123!'

async function addUser(admin: string, username: string, role = 'member') {
  const response = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role } })
  expect(response.status).toBe(201)
  return (await response.json<{ user: AuthUser }>()).user
}

/** Signs a member in with a permanent password (the temporary one must be replaced first). */
async function signIn(username: string) {
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: NEW_PASSWORD } }))
}

const list = async (cookie: string, query = '') => (await call(`/api/admin/users${query}`, { cookie })).json<Page>()
const usernames = (page: Page) => page.items.map((user) => user.username)
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

describe('GET /api/admin/users', () => {
  it('lists newest accounts first with created_at, and reports the total', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    await addUser(cookie, 'alice')
    await addUser(cookie, 'bob')
    const page = await list(cookie)
    expect(page.total).toBe(3)
    expect(usernames(page)).toEqual(['bob', 'alice', 'owner'])
    expect(page.items[0]!.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
  })

  it('pages, sorts, searches, and filters on the server', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    for (const name of ['alice', 'albert', 'bob']) await addUser(cookie, name)
    await addUser(cookie, 'carol', 'admin')
    expect(usernames(await list(cookie, '?sort=username&size=2&page=2'))).toEqual(['bob', 'carol'])
    expect(usernames(await list(cookie, '?q=AL&sort=username'))).toEqual(['albert', 'alice'])
    expect(usernames(await list(cookie, '?role=admin&sort=username'))).toEqual(['carol', 'owner'])
    expect((await list(cookie, '?q=%25')).total).toBe(0)
    expect((await list(cookie, '?sort=password_hash&role=bogus&size=9999')).total).toBe(5)
  })

  it('filters by status, including several values at once', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    const alice = await addUser(cookie, 'alice')
    await addUser(cookie, 'bob')
    await call(`/api/admin/users/${alice.id}`, { method: 'PUT', cookie, body: { active: false } })
    expect(usernames(await list(cookie, '?status=inactive'))).toEqual(['alice'])
    expect((await list(cookie, '?status=active,inactive')).total).toBe(3)
  })

  it('stays admin-only', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    await addUser(cookie, 'alice')
    expect((await call('/api/admin/users?q=a', { cookie: await signIn('alice') })).status).toBe(403)
    expect((await call('/api/admin/users')).status).toBe(401)
  })
})

describe('GET /api/admin/users/stats', () => {
  it('counts accounts by kind', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    const alice = await addUser(cookie, 'alice')
    await addUser(cookie, 'bob', 'admin')
    await call(`/api/admin/users/${alice.id}`, { method: 'PUT', cookie, body: { active: false } })
    expect(await (await call('/api/admin/users/stats', { cookie })).json<UserStats>()).toEqual({ total: 3, admins: 2, inactive: 1, mustChange: 2 })
  })

  it('is admin-only', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    await addUser(cookie, 'alice')
    expect((await call('/api/admin/users/stats', { cookie: await signIn('alice') })).status).toBe(403)
    expect((await call('/api/admin/users/stats')).status).toBe(401)
  })
})

describe('DELETE /api/admin/users/:id', () => {
  it('removes the account together with its sessions and recipes', async () => {
    const { cookie: admin } = await bootstrapAdmin('owner')
    const alice = await addUser(admin, 'alice')
    const aliceCookie = await signIn('alice')
    expect((await call('/api/recipes', { method: 'POST', cookie: aliceCookie, body: { title: 'Soup' } })).status).toBe(201)
    const count = (table: string) => inMain((sql) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`, alice.id).one().n)
    expect([await count('recipes'), await count('auth_sessions')]).toEqual([1, 1])

    expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect([await count('recipes'), await count('auth_sessions')]).toEqual([0, 0])
    expect((await call('/api/recipes', { cookie: aliceCookie })).status).toBe(401)
    expect(usernames(await list(admin))).toEqual(['owner'])
  })

  it('refuses to delete the signed-in admin', async () => {
    const { cookie, user } = await bootstrapAdmin('owner')
    const response = await call(`/api/admin/users/${user.id}`, { method: 'DELETE', cookie })
    expect(response.status).toBe(409)
    expect((await list(cookie)).total).toBe(1)
  })

  it('rejects unknown and malformed ids', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    expect((await call('/api/admin/users/999', { method: 'DELETE', cookie })).status).toBe(404)
    for (const id of ['0', 'abc', '1.5', '-2']) expect((await call(`/api/admin/users/${id}`, { method: 'DELETE', cookie })).status).toBe(400)
  })

  it('is admin-only and needs the same-origin check', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    const alice = await addUser(cookie, 'alice')
    const bob = await addUser(cookie, 'bob')
    expect((await call(`/api/admin/users/${bob.id}`, { method: 'DELETE', cookie: await signIn('alice') })).status).toBe(403)
    expect((await call(`/api/admin/users/${bob.id}`, { method: 'DELETE' })).status).toBe(401)
    expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie, headers: { Origin: 'http://evil.example' } })).status).toBe(403)
    expect((await list(cookie)).total).toBe(3)
  })
})

describe('DELETE /api/admin/users/:id and data outside the MealHelperDb object', () => {
  it('removes uploaded files and chat history together with the account', async () => {
    const { cookie: admin } = await bootstrapAdmin('owner')
    const alice = await addUser(admin, 'alice')
    const aliceCookie = await signIn('alice')
    const form = new FormData()
    form.append('file', new File(['2 eggs'], 'recipe.txt', { type: 'text/plain' }))
    const upload = await exports.default.fetch(new Request(`${ORIGIN}/api/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: aliceCookie }, body: form }))
    expect(upload.status).toBe(201)
    await runInDurableObject(env.CHAT.getByName(`user-${alice.id}`), (_, state) =>
      state.storage.sql.exec('INSERT INTO chat_messages (message, created_at) VALUES (?, ?)', JSON.stringify({ role: 'user', content: 'hi', timestamp: 1 }), Date.now()))
    expect((await env.FILES.list()).objects).toHaveLength(1)

    expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect((await env.FILES.list()).objects).toHaveLength(0)
    const rows = await runInDurableObject(env.CHAT.getByName(`user-${alice.id}`), (chat) => chat.session())
    expect(rows).toEqual([])
  })
})
