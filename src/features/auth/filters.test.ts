import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setFilters, type FilterFns } from '@/server/filters'
import { hashPassword } from '@/features/auth/server'
import { LOGIN } from '@/app.config'
import { STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
/** An account as an import from another system would leave it: no forced password change. */
const importAccount = (username: string, passwordHash: string) => inMain(sql => LOGIN === 'email'
  ? sql.exec("INSERT INTO users (username, email, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, 'member', 0, '2026-01-01T00:00:00.000Z')", username, loginName(username), passwordHash)
  : sql.exec("INSERT INTO users (username, password_hash, role, must_change_password, created_at) VALUES (?, ?, 'member', 0, '2026-01-01T00:00:00.000Z')", username, passwordHash))
const login = (username: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username: loginName(username), password } })

// Each test starts from the starter's behaviour, without the filters of the build's plugins and project (a project may
// change these very values), and gets the build's filters back afterwards.
let build: readonly FilterFns[] = []
beforeEach(() => { build = setFilters([]) })
afterEach(() => { setFilters(build) })
/** Runs the rest of the test with only these filters. */
const withFilters = (filters: FilterFns) => { setFilters([filters]) }

describe('auth filters', () => {
  it('auth.loginPasswordValid lets imported accounts with short passwords sign in', async () => {
    await bootstrapAdmin()
    await importAccount('lama', await hashPassword('pendek', env.AUTH_PEPPER))
    expect((await login('lama', 'pendek')).status).toBe(400)
    withFilters({ 'auth.loginPasswordValid': (valid, password) => valid || password.length >= 1 })
    expect((await login('lama', 'pendek')).status).toBe(200)
  })

  it('auth.passwordVerifiers accepts another hash format once, then upgrades it', async () => {
    await bootstrapAdmin()
    await importAccount('impor', 'legacy$Old-password-123')
    const legacy = { matches: (stored: string) => stored.startsWith('legacy$'), verify: async (password: string, stored: string) => stored === `legacy$${password}` }
    expect((await login('impor', 'Old-password-123')).status).toBe(401)
    withFilters({ 'auth.passwordVerifiers': verifiers => [...verifiers, legacy] })
    expect((await login('impor', 'Wrong-password-123')).status).toBe(401)
    expect((await login('impor', 'Old-password-123')).status).toBe(200)
    const stored = await inMain(sql => sql.exec<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'impor'").one().password_hash)
    expect(stored).toMatch(/^pbkdf2-sha256\$/)
  })

  it('auth.homeAfterLogin chooses where /login sends a signed-in user', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/login', { cookie })).headers.get('location')).toBe('/app')
    withFilters({ 'auth.homeAfterLogin': (path, user) => user.role === 'admin' ? '/admin' : path })
    expect((await call('/login', { cookie })).headers.get('location')).toBe('/admin')
  })
})

describe.skipIf(!STARTER_ACCOUNTS)('deleting an account that other data still points at', () => {
  it('answers 409 and deletes nothing', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const created = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'kasir', password: 'Initial-password-123!', role: 'member' } })
    const { user } = await created.json<{ user: { id: number } }>()
    // A feature's history that must outlive nobody: a reference without ON DELETE.
    await inMain(sql => { sql.exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, cashier_id INTEGER NOT NULL REFERENCES users(id))'); sql.exec('INSERT INTO orders (cashier_id) VALUES (?)', user.id) })
    const response = await call(`/api/admin/users/${user.id}`, { method: 'DELETE', cookie: admin })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Akun masih dipakai data lain dan tidak dapat dihapus. Nonaktifkan saja.' })
    expect(await inMain(sql => sql.exec('SELECT id FROM users WHERE id = ?', user.id).toArray().length)).toBe(1)
    expect(cookieOf(await login('kasir', 'Initial-password-123!'))).not.toBe('')
  })
})
