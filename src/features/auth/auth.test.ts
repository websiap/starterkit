import { describe, expect, it } from 'vitest'
import { PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

const login = (username: string, password: string, ip?: string) =>
  call('/api/auth/login', { method: 'POST', body: { username, password }, ip })

/** Creates a second account as admin and returns its id. */
async function createUser(admin: string, username: string, role = 'member') {
  const response = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role } })
  expect(response.status).toBe(201)
  return (await response.json<{ user: { id: number } }>()).user.id
}

/** Logs in a freshly created account and finishes the forced password change. */
async function activate(username: string, permanent: string) {
  const first = cookieOf(await login(username, PASSWORD))
  expect((await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: permanent } })).status).toBe(200)
  return cookieOf(await login(username, permanent))
}

describe('bootstrap', () => {
  it('starts in setup mode and redirects every area to setup', async () => {
    expect((await (await call('/api/auth/me')).json<{ setup: boolean }>()).setup).toBe(true)
    expect((await call('/admin')).headers.get('location')).toBe('/setup')
  })

  it('lets exactly one concurrent registration win and then closes registration', async () => {
    const attempts = await Promise.all(['owner', 'otherowner'].map(username =>
      call('/api/auth/register', { method: 'POST', body: { username: loginName(username), password: PASSWORD } })))
    expect(attempts.map((r: Response) => r.status).sort()).toEqual([200, 409])
    const winner = attempts.find((r: Response) => r.status === 200)!
    expect((await winner.json<{ user: { role: string } }>()).user.role).toBe('admin')
    expect((await call('/api/auth/register', { method: 'POST', body: { username: loginName('intruder'), password: PASSWORD } })).status).toBe(409)
    expect((await call('/setup')).headers.get('location')).toBe('/login')
  })
})

describe('accounts and sessions', () => {
  it.skipIf(!STARTER_ACCOUNTS)('protects the last active admin', async () => {
    const { cookie, user } = await bootstrapAdmin()
    expect((await call(`/api/admin/users/${user.id}`, { method: 'PUT', cookie, body: { active: false } })).status).toBe(409)
    expect((await call(`/api/admin/users/${user.id}`, { method: 'PUT', cookie, body: { role: 'member' } })).status).toBe(409)
  })

  it.skipIf(!STARTER_ACCOUNTS)('forces a password change before access and revokes sessions after it', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await createUser(admin, 'member')
    const initial = cookieOf(await login('member', PASSWORD))
    expect((await call('/api/admin/users', { cookie: initial })).status).toBe(403)
    expect((await call('/admin', { cookie: initial })).headers.get('location')).toBe('/password')
    expect((await call('/api/auth/password', { method: 'POST', cookie: initial, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })).status).toBe(200)
    expect((await call('/api/auth/me', { cookie: initial })).status).toBe(200)
    expect((await (await call('/api/auth/me', { cookie: initial })).json<{ user: unknown }>()).user).toBeNull()
  })

  it.skipIf(!STARTER_ACCOUNTS)('keeps user management admin-only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await createUser(admin, 'member')
    const member = await activate('member', 'Permanent-member-123!')
    expect((await call('/api/admin/users', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/users', { cookie: admin })).status).toBe(200)
  })

  it.skipIf(!STARTER_ACCOUNTS)('revokes sessions on disable and allows reset with a temporary password', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const id = await createUser(admin, 'member')
    const member = await activate('member', 'Permanent-member-123!')
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body: { active: false } })).status).toBe(200)
    expect((await (await call('/api/auth/me', { cookie: member })).json<{ user: unknown }>()).user).toBeNull()
    expect((await login('member', 'Permanent-member-123!')).status).toBe(401)
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body: { active: true, password: 'Reset-member-123!' } })).status).toBe(200)
    expect((await login('member', 'Reset-member-123!')).status).toBe(200)
  })

  it('logout revokes the current session', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/auth/logout', { method: 'POST', cookie })).status).toBe(200)
    expect((await call('/api/admin/users', { cookie })).status).toBe(401)
  })
})

describe('throttling', () => {
  it('limits failed logins per client and username', async () => {
    await bootstrapAdmin()
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await login(loginName('missing-account'), 'Wrong-password-123!', '192.0.2.10')).status)
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429])
  })
})
