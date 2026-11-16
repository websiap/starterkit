import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { verifyPassword } from '@/features/auth/server'
import { bootstrapAdmin, call, cookieOf } from './test-helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
const login = (username: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username, password } })

/** What PHP's password_hash writes: `$2y$` instead of bcryptjs's `$2b$`. */
const phpHash = (password: string) => bcrypt.hashSync(password, 4).replace(/^\$2[ab]\$/, '$2y$')

describe('bcrypt accounts imported from the old app', () => {
  it('verifies a PHP bcrypt hash and asks for a rehash', async () => {
    const stored = phpHash('abc123')
    expect(stored.startsWith('$2y$')).toBe(true)
    expect(await verifyPassword('abc123', stored, env.AUTH_PEPPER)).toEqual({ ok: true, rehash: true })
    expect((await verifyPassword('abc124', stored, env.AUTH_PEPPER)).ok).toBe(false)
    expect((await verifyPassword('abc123', '$2y$04$short', env.AUTH_PEPPER)).ok).toBe(false)
  })

  it('logs in with a short legacy password, upgrades the hash, and forces a password change', async () => {
    await bootstrapAdmin()
    sql((s) => s.exec('INSERT INTO users (username, password_hash, role, must_change_password, active, created_at) VALUES (?, ?, ?, 1, 1, ?)', 'ivo-01', phpHash('abc123'), 'member', new Date().toISOString()))
    expect((await login('ivo-01', 'wrong')).status).toBe(401)
    const response = await login('IVO-01', 'abc123')
    expect(response.status).toBe(200)
    expect((await response.json<{ user: { must_change_password: boolean } }>()).user.must_change_password).toBe(true)
    expect(await sql((s) => s.exec<{ password_hash: string }>("SELECT password_hash FROM users WHERE username = 'ivo-01'").one().password_hash)).toMatch(/^pbkdf2-sha256\$/)
    // The same short password keeps working after the upgrade, and can be replaced by a strong one.
    const cookie = cookieOf(await login('ivo-01', 'abc123'))
    expect((await call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: 'abc123', newPassword: 'x' } })).status).toBe(400)
    expect((await call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword: 'abc123', newPassword: 'A-much-longer-password-1' } })).status).toBe(200)
    expect((await login('ivo-01', 'A-much-longer-password-1')).status).toBe(200)
  })
})
