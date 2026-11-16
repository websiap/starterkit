import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import plugin from './plugin'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// Catat Bareng's account rules: only the first admin registers; everyone else is created by an admin, and deleting
// an account keeps the shared book.
const register = (username: string) => call('/api/auth/register', { method: 'POST', body: { username, password: PASSWORD } })
const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const html = (path: string) => call(path, { headers: { 'Content-Type': 'text/html' } })

describe('registration', () => {
  it('closes registration permanently after the first admin', async () => {
    await bootstrapAdmin()
    const response = await register('second')
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Pendaftaran ditutup.' })
    const signup = await html('/signup')
    expect([signup.status, signup.headers.get('location')]).toEqual([302, '/login'])
  })

  it('rejects enabling public signup without saving it, and keeps account creation admin-only', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ errors: { 'auth.publicSignup': expect.any(String) } })
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.publicSignup': false })
    expect((await register('second')).status).toBe(409)
    expect((await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'second', password: PASSWORD, role: 'member' } })).status).toBe(201)
  })

  it('removes a public-signup value saved before the upgrade (catatbareng_0002_close_signup)', async () => {
    const migration = plugin.migrations.find(m => m.name === 'catatbareng_0002_close_signup')!
    const count = () => inMain(sql => sql.exec<{ n: number }>("SELECT count(*) AS n FROM settings WHERE key = 'auth.publicSignup'").one().n)
    await inMain(sql => sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')"))
    expect(await count()).toBe(1)
    await inMain(sql => sql.exec(migration.sql))
    expect(await count()).toBe(0)
    expect(await (await register('first')).json()).toMatchObject({ user: { role: 'admin' } })
    expect((await register('second')).status).toBe(409)
  })
})

describe('DELETE /api/admin/users/:id', () => {
  it('removes the account and its sessions without removing shared expenses', async () => {
    const { cookie: admin } = await bootstrapAdmin('owner')
    const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'alice', password: PASSWORD, role: 'member' } })
    const alice = (await created.json<{ user: AuthUser }>()).user
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const aliceCookie = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'Permanent-member-123!' } }))
    expect((await call('/api/expenses', { method: 'POST', cookie: aliceCookie, body: { operationId: crypto.randomUUID(), accountId: alice.id, amount: 12000, date: '2026-11-10', note: 'Bersama', categoryId: null, splits: [] } })).status).toBe(201)
    const sessions = () => inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM auth_sessions WHERE user_id = ?', alice.id).one().n)
    expect(await sessions()).toBe(1)

    expect((await call(`/api/admin/users/${alice.id}`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await sessions()).toBe(0)
    expect((await call('/api/expenses', { cookie: aliceCookie })).status).toBe(401)
    const snapshot = await (await call('/api/expenses?start=2026-11-10&end=2026-11-10', { cookie: admin })).json<{ expenses: { note: string; createdByName: string }[] }>()
    expect(snapshot.expenses).toMatchObject([{ note: 'Bersama', createdByName: 'alice' }])
  })
})

describe('the /app shell', () => {
  it('carries the service worker marker on /app pages only', async () => {
    const { cookie } = await bootstrapAdmin()
    const page = async (path: string) => (await call(path, { cookie, headers: { 'Content-Type': 'text/html' } })).text()
    const marker = '<meta name="catatbareng-shell" content="app"'
    expect(await page('/app')).toContain(marker)
    expect(await page('/app/summary')).toContain(marker)
    expect(await page('/admin')).not.toContain(marker)
    expect(await page('/')).not.toContain(marker)
  })
})
