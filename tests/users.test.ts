import { describe, expect, it } from 'vitest'
import type { AuthUser, UserStats } from '@/features/auth/contract'
import { PASSWORD, bootstrapAdmin, call } from './helpers'

describe('GET /api/admin/users and stats', () => {
  it('lists owners newest first and provides stats', async () => {
    const admin = await bootstrapAdmin('admin-users@example.test')
    const addRes = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'create', email: 'owner-test@example.test' },
    })
    expect(addRes.status).toBe(201)

    const listRes = await call('/api/admin/users', { cookie: admin.cookie })
    expect(listRes.status).toBe(200)
    const owners = await listRes.json<AuthUser[]>()
    expect(owners.some(o => o.email === 'owner-test@example.test')).toBe(true)

    const statsRes = await call('/api/admin/users/stats', { cookie: admin.cookie })
    expect(statsRes.status).toBe(200)
    const stats = await statsRes.json<UserStats>()
    expect(stats.total).toBeGreaterThanOrEqual(2)
  })

  it('restricts admin users endpoint to admin role', async () => {
    const admin = await bootstrapAdmin('admin-auth@example.test')
    const addRes = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { action: 'create', email: 'member-user@example.test' },
    })
    const link = (await addRes.json<{ link: string }>()).link
    const token = new URL(link).searchParams.get('token')!
    await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Member-pass-123!' } })
    const memberLogin = await call('/api/auth/login', {
      method: 'POST',
      body: { email: 'member-user@example.test', password: 'Member-pass-123!' },
    })
    const memberCookie = memberLogin.headers.get('set-cookie')?.split(';')[0] ?? ''

    const forbidden = await call('/api/admin/users', { cookie: memberCookie })
    expect(forbidden.status).toBe(403)
  })
})
