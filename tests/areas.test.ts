import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf } from './helpers'

const location = async (path: string, cookie = '') => (await call(path, { cookie })).headers.get('location')

async function memberCookie(admin: string) {
  const res = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { action: 'create', email: 'member-area@example.test' } })
  const link = (await res.json<{ link: string }>()).link
  const token = new URL(link).searchParams.get('token')!
  await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { email: 'member-area@example.test', password: 'Permanent-member-123!' } }))
}

describe('account screens', () => {
  it('shows only setup before the first admin exists', async () => {
    for (const path of ['/login', '/password', '/app', '/admin']) {
      expect(await location(path)).toBe('/setup')
    }
    expect((await call('/setup')).status).toBe(200)
  })

  it('serves login and hides setup', async () => {
    const { cookie } = await bootstrapAdmin('admin-area@example.test')
    expect((await call('/login')).status).toBe(200)
    expect(await location('/setup')).toBe('/login')
    expect(await location('/password')).toBe('/login')
  })

  it('sends logged-in admin from login to admin area', async () => {
    const { cookie } = await bootstrapAdmin('admin-area2@example.test')
    expect(await location('/login', cookie)).toBe('/admin')
    expect((await call('/password', { cookie })).status).toBe(200)
  })
})

describe('SPA areas', () => {
  it('requires a session for /app and /admin', async () => {
    await bootstrapAdmin('admin-area3@example.test')
    expect(await location('/app')).toBe('/login?next=%2Fapp')
    expect(await location('/admin')).toBe('/login?next=%2Fadmin')
  })

  it('lets admins open both areas and keeps members out of admin', async () => {
    const { cookie: admin } = await bootstrapAdmin('admin-area4@example.test')
    expect((await call('/app', { cookie: admin })).status).toBe(200)
    expect((await call('/admin', { cookie: admin })).status).toBe(200)
    const member = await memberCookie(admin)
    expect((await call('/app', { cookie: member })).status).toBe(200)
    expect(await location('/admin', member)).toBe('/app')
  })
})
