import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AdminRequest } from '@/server/plugin'
import { definePlugin } from '@/server/plugin'
import { plugins } from '@/server/plugins'
import { PASSWORD, SIGNUP_EDITABLE, accountSession, bootstrapAdmin, call, loginName, secretOf } from './helpers'

/** Admin creates a member who has finished the first-login password change. */
const member = (admin: string) => accountSession(admin, 'member')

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
    expect((await call('/api/admin/settings', { cookie })).status).toBe(403)
    expect((await call('/api/admin/users', { cookie: admin })).status).toBe(200)
  })

  it('asks each plugin\'s adminAccess about an admin, never about a member or other paths', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const cookie = await member(admin)
    const asked: AdminRequest[] = []
    const probe = definePlugin({ name: 'probe', adminAccess: async (_, __, request) => {
      asked.push(request)
      return request.path === '/api/admin/users' && request.method === 'GET' ? null : 'Anda tidak punya akses.'
    } })
    plugins.active.push(probe)
    try {
      expect((await call('/api/admin/users', { cookie })).status).toBe(403)
      expect((await call('/api/auth/me', { cookie: admin })).status).toBe(200)
      expect((await call('/api/anything', { cookie: admin })).status).toBe(404)
      expect(asked).toEqual([])
      expect((await call('/api/admin/users', { cookie: admin })).status).toBe(200)
      const refused = await call('/api/admin/settings', { cookie: admin })
      expect(refused.status).toBe(403)
      expect(await refused.json()).toEqual({ error: 'Anda tidak punya akses.' })
      expect((await call('/api/admin/unknown', { cookie: admin })).status).toBe(403)
      expect((await call('/api/admin/users', { method: 'POST', cookie: admin, body: {} })).status).toBe(403)
      expect(asked).toEqual([{ method: 'GET', path: '/api/admin/users' }, { method: 'GET', path: '/api/admin/settings' }, { method: 'GET', path: '/api/admin/unknown' }, { method: 'POST', path: '/api/admin/users' }])
    } finally {
      plugins.active.splice(plugins.active.indexOf(probe), 1)
    }
  })
})

describe('registration', () => {
  const register = (username: string, role: 'member' | 'admin' = 'member') => call('/api/auth/register', { method: 'POST', body: { username: loginName(username), password: secretOf(role) } })
  const setPublicSignup = async (cookie: string, value: boolean) =>
    expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': value } } })).status).toBe(200)

  it('closes registration after the first admin while auth.publicSignup is off', async () => {
    await bootstrapAdmin()
    const response = await register('second')
    expect(response.status).toBe(409)
  })

  it.skipIf(!SIGNUP_EDITABLE)('creates members once an admin turns auth.publicSignup on, and closes again when it is turned off', async () => {
    const { cookie } = await bootstrapAdmin()
    await setPublicSignup(cookie, true)
    const second = await register('second')
    expect(second.status).toBe(200)
    expect(await second.json()).toMatchObject({ user: { username: loginName('second'), role: 'member', must_change_password: false } })
    expect((await register('second')).status).toBe(409)
    await setPublicSignup(cookie, false)
    expect((await register('third')).status).toBe(409)
  })

  it('makes the first account an admin whatever the setting says', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')")
    })
    expect(await (await register('first', 'admin')).json()).toMatchObject({ user: { role: 'admin' } })
    // A project that hides the setting ignores the saved value.
    expect(await (await register('second')).json()).toMatchObject(SIGNUP_EDITABLE ? { user: { role: 'member' } } : { error: expect.any(String) })
  })
})
