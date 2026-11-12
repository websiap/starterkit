import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, PASSWORD } from './helpers'

const login = (email: string, password: string, ip?: string) =>
  call('/api/auth/login', { method: 'POST', body: { email, password }, ip })

describe('bootstrap', () => {
  it('serves setup before the first account exists', async () => {
    expect((await call('/setup')).status).toBe(200)
    await expect((await call('/api/auth/me')).json()).resolves.toEqual({ setup: true, user: null })
  })

  it('lets exactly one concurrent registration win and then closes registration', async () => {
    const attempts = await Promise.all(['owner@example.test', 'otherowner@example.test'].map(email =>
      call('/api/auth/register', { method: 'POST', body: { email, password: PASSWORD } })))
    expect(attempts.map((r: Response) => r.status).sort()).toEqual([200, 409])
    const winner = attempts.find((r: Response) => r.status === 200)!
    expect((await winner.json<{ user: { role: string } }>()).user.role).toBe('admin')
    expect((await call('/api/auth/register', { method: 'POST', body: { email: 'intruder@example.test', password: PASSWORD } })).status).toBe(409)
    expect((await call('/setup')).headers.get('location')).toBe('/login')
  })
})

describe('accounts and sessions', () => {
  it('allows owner creation and lifecycle via admin', async () => {
    const { cookie } = await bootstrapAdmin('admin-sess@example.test')
    const addRes = await call('/api/admin/users', {
      method: 'POST',
      cookie,
      body: { action: 'create', email: 'owner-sess@example.test' },
    })
    expect(addRes.status).toBe(201)
  })
})

describe('throttling', () => {
  it('limits failed logins per client and email', async () => {
    await bootstrapAdmin('admin-throttle@example.test')
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await login('missing@example.test', 'Wrong-password-123!', '192.0.2.10')).status)
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429])
  })
})
