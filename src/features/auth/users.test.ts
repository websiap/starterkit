import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser, UserStats } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { definePlugin } from '@/server/plugin'
import { plugins } from '@/server/plugins'
import { PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf, secretOf } from '../../../tests/helpers'

type Page = ListPage<AuthUser>
const NEW_PASSWORD = secretOf('member', 'Permanent-member-123!')

async function addUser(admin: string, username: string, role = 'member') {
  const response = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: secretOf(role as 'member' | 'admin'), role, current_password: PASSWORD } })
  expect(response.status).toBe(201)
  return (await response.json<{ user: AuthUser }>()).user
}

/** Signs a member in with a permanent password (the temporary one must be replaced first). */
async function signIn(username: string) {
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: secretOf('member') } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf('member'), newPassword: NEW_PASSWORD } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: NEW_PASSWORD } }))
}

const list = async (cookie: string, query = '') => (await call(`/api/admin/users${query}`, { cookie })).json<Page>()
const usernames = (page: Page) => page.items.map((user) => user.username)
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

describe.skipIf(!STARTER_ACCOUNTS)('GET /api/admin/users', () => {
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

describe.skipIf(!STARTER_ACCOUNTS)('GET /api/admin/users/stats', () => {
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

describe.skipIf(!STARTER_ACCOUNTS)('DELETE /api/admin/users/:id', () => {
  // Other features' rows that point at the account (notes) are checked in their own tests.
  it('removes the account together with its sessions', async () => {
    const { cookie: admin } = await bootstrapAdmin('owner')
    const alice = await addUser(admin, 'alice')
    const aliceCookie = await signIn('alice')
    const sessions = () => inMain((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM auth_sessions WHERE user_id = ?', alice.id).one().n)
    expect(await sessions()).toBe(1)

    expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await sessions()).toBe(0)
    expect(await (await call('/api/auth/me', { cookie: aliceCookie })).json()).toMatchObject({ user: null })
    expect(usernames(await list(admin))).toEqual(['owner'])
  })

  it('then calls each enabled plugin\'s userDeleted, not when the delete is refused', async () => {
    const deleted: number[] = []
    const probe = definePlugin({ name: 'probe', userDeleted: async (_, id) => { deleted.push(id) } })
    plugins.active.push(probe)
    try {
      const { cookie: admin, user: owner } = await bootstrapAdmin('owner')
      const alice = await addUser(admin, 'alice')
      expect((await call(`/api/admin/users/${owner.id}`, { method: 'DELETE', cookie: admin })).status).toBe(409)
      expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
      expect(deleted).toEqual([alice.id])
    } finally {
      plugins.active.splice(plugins.active.indexOf(probe), 1)
    }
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
