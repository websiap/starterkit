import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { register } from '@/features/auth/server'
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
  const main = () => env.DB.get(env.DB.idFromName('main'))
  const signup = (publicSignup: boolean, username: string) => runInDurableObject(main(), (_, state) =>
    register(state.storage, env.AUTH_PEPPER, publicSignup, username, PASSWORD, 'test-client'))

  it('closes registration after the first admin when public signup is off', async () => {
    await bootstrapAdmin()
    expect(await signup(false, 'second')).toEqual({ error: 'Pendaftaran ditutup.', status: 409 })
  })

  it('creates members after the first admin when public signup is on', async () => {
    const first = await signup(true, 'first')
    expect('user' in first && first.user.role).toBe('admin')
    const second = await signup(true, 'second')
    expect('user' in second && second.user.role).toBe('member')
    expect('user' in second && second.user.must_change_password).toBe(false)
    expect(await signup(true, 'second')).toEqual({ error: 'Username sudah dipakai.', status: 409 })
  })
})
