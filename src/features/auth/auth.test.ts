import { describe, expect, it } from 'vitest'
import { PROJECT } from '@/app.config'
import { PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf, loginName, roleChange, secretOf } from '../../../tests/helpers'
import { clientAddress } from './http'

const login = (username: string, password: string, ip?: string) =>
  call('/api/auth/login', { method: 'POST', body: { username, password }, ip })

/** Creates a second account as admin and returns its id. */
async function createUser(admin: string, username: string, role = 'member') {
  const response = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: secretOf(role as 'member' | 'admin'), role } })
  expect(response.status).toBe(201)
  return (await response.json<{ user: { id: number } }>()).user.id
}

/** Logs in a freshly created account and finishes the forced password change. */
async function activate(username: string, permanent: string) {
  const first = cookieOf(await login(username, secretOf('member')))
  expect((await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: secretOf('member'), newPassword: permanent } })).status).toBe(200)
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
    expect((await call(`/api/admin/users/${user.id}`, { method: 'PUT', cookie, body: roleChange('member') })).status).toBe(409)
  })

  it.skipIf(!STARTER_ACCOUNTS)('forces a password change before access and revokes sessions after it', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await createUser(admin, 'member')
    const initial = cookieOf(await login('member', secretOf('member')))
    expect((await call('/api/admin/users', { cookie: initial })).status).toBe(403)
    expect((await call('/admin', { cookie: initial })).headers.get('location')).toBe('/password')
    expect((await call('/api/auth/password', { method: 'POST', cookie: initial, body: { currentPassword: secretOf('member'), newPassword: secretOf('member', 'Permanent-member-123!') } })).status).toBe(200)
    expect((await call('/api/auth/me', { cookie: initial })).status).toBe(200)
    expect((await (await call('/api/auth/me', { cookie: initial })).json<{ user: unknown }>()).user).toBeNull()
  })

  it.skipIf(!STARTER_ACCOUNTS)('keeps user management admin-only', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await createUser(admin, 'member')
    const member = await activate('member', secretOf('member', 'Permanent-member-123!'))
    expect((await call('/api/admin/users', { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/users', { cookie: admin })).status).toBe(200)
  })

  it.skipIf(!STARTER_ACCOUNTS)('revokes sessions on disable and allows reset with a temporary password', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const id = await createUser(admin, 'member')
    const member = await activate('member', secretOf('member', 'Permanent-member-123!'))
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body: { active: false } })).status).toBe(200)
    expect((await (await call('/api/auth/me', { cookie: member })).json<{ user: unknown }>()).user).toBeNull()
    expect((await login('member', secretOf('member', 'Permanent-member-123!'))).status).toBe(401)
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin, body: { active: true, password: secretOf('member', 'Reset-member-123!') } })).status).toBe(200)
    expect((await login('member', secretOf('member', 'Reset-member-123!'))).status).toBe(200)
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

  it('lets the owner sign in after failures from other clients', async () => {
    await bootstrapAdmin()
    for (let i = 1; i <= 6; i++) expect((await login(loginName('owner'), 'Wrong-password-123!', `192.0.2.${i}`)).status).toBe(401)
    expect((await login(loginName('owner'), PASSWORD, '198.51.100.7')).status).toBe(200)
  })

  it('caps failures for one name across many clients', async () => {
    await bootstrapAdmin()
    for (let i = 1; i <= (PROJECT.memberPin ? 10 : 50); i++) expect((await login(loginName('owner'), 'Wrong-password-123!', `10.0.${i >> 8}.${i & 255}`)).status).toBe(401)
    expect((await login(loginName('owner'), PASSWORD, '198.51.100.7')).status).toBe(429)
  })

  it('counts an IPv6 client by its /64 network', async () => {
    await bootstrapAdmin()
    for (let i = 1; i <= 5; i++) expect((await login(loginName(`missing-${i}`), 'Wrong-password-123!', `2001:db8:0:1::${i}`)).status).toBe(401)
    expect((await login(loginName('missing-6'), 'Wrong-password-123!', '2001:0DB8:0000:0001:abcd::9')).status).toBe(429)
    expect((await login(loginName('missing-6'), 'Wrong-password-123!', '2001:db8:0:2::1')).status).toBe(401)
  })
})

describe('clientAddress', () => {
  it('keeps IPv4 whole and reduces IPv6 to its /64', () => {
    expect(clientAddress('192.0.2.1')).toBe('192.0.2.1')
    expect(clientAddress('::ffff:192.0.2.1')).toBe('192.0.2.1')
    expect(clientAddress('2001:DB8::1')).toBe('2001:db8:0:0::/64')
    expect(clientAddress('2001:db8:0:1:2:3:4:5')).toBe('2001:db8:0:1::/64')
    expect(clientAddress('::1')).toBe('0:0:0:0::/64')
    expect(clientAddress('1:2:3:4:5:6:7::8')).toBe('1:2:3:4:5:6:7::8')
    expect(clientAddress('not-an-ip')).toBe('not-an-ip')
  })
})
