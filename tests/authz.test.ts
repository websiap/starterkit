import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'

/** Admin creates a member; the member finishes the forced password change and logs in again. */
async function member(admin: string, username = 'member') {
  expect((await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })).status).toBe(201)
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

describe('API access by folder', () => {
  it('keeps /api/auth/* public', async () => {
    expect((await call('/api/auth/me')).status).toBe(200)
    expect((await call('/api/auth/password', { method: 'POST', body: { currentPassword: PASSWORD, newPassword: 'Another-password-123!' } })).status).toBe(401)
  })

  it('protects every other API path by default, including unknown ones', async () => {
    expect((await call('/api/anything')).status).toBe(401)
    const { cookie } = await bootstrapAdmin()
    const known = await call('/api/anything', { cookie })
    expect(known.status).toBe(404)
    expect(known.headers.get('content-type')).toContain('application/json')
  })

  it('limits /api/admin/** to admins', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const cookie = await member(admin)
    expect((await call('/api/admin/users', { cookie })).status).toBe(403)
    expect((await call('/api/admin/users/1', { method: 'PUT', cookie, body: { role: 'member' } })).status).toBe(403)
    expect((await call('/api/admin/users', { cookie: admin })).status).toBe(200)
  })
})

describe('registration', () => {
  const register = (username: string) => call('/api/auth/register', { method: 'POST', body: { username, password: PASSWORD } })

  it('closes registration permanently after the first admin', async () => {
    await bootstrapAdmin()
    const response = await register('second')
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'Pendaftaran ditutup.' })
  })

  it('rejects attempts to enable public registration and keeps account creation admin-only', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ errors: { 'auth.publicSignup': expect.any(String) } })
    expect((await register('second')).status).toBe(409)
    expect((await call('/api/admin/users', { method: 'POST', cookie, body: { username: 'second', password: PASSWORD, role: 'member' } })).status).toBe(201)
  })

  it('creates only the first admin even when a stale public-signup setting is true', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')")
    })
    expect(await (await register('first')).json()).toMatchObject({ user: { role: 'admin' } })
    const second = await register('second')
    expect(second.status).toBe(409)
    expect(await second.json()).toEqual({ error: 'Pendaftaran ditutup.' })
    expect(await (await call('/api/auth/login', { method: 'POST', body: { username: 'second', password: PASSWORD } })).json()).toHaveProperty('error')
  })
})
