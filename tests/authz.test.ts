import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, PASSWORD } from './helpers'

async function member(admin: string, email = 'member@example.test') {
  const res = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { action: 'create', email } })
  expect(res.status).toBe(201)
  const link = (await res.json<{ link: string }>()).link
  const token = new URL(link).searchParams.get('token')!
  await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { email, password: 'Permanent-member-123!' } }))
}

describe('API access by folder', () => {
  it('requires authentication on /api/* except /api/auth/*', async () => {
    await bootstrapAdmin('admin-api@example.test')
    expect((await call('/api/businesses')).status).toBe(401)
  })

  it('limits /api/admin/** to admins', async () => {
    const { cookie } = await bootstrapAdmin('admin-folder@example.test')
    const memberCookie = await member(cookie)
    expect((await call('/api/admin/users', { cookie: memberCookie })).status).toBe(403)
    expect((await call('/api/admin/settings', { cookie: memberCookie })).status).toBe(403)
  })
})

describe('registration', () => {
  it('closes registration after the first admin unconditionally', async () => {
    await bootstrapAdmin('admin-reg@example.test')
    const response = await call('/api/auth/register', { method: 'POST', body: { email: 'second@example.test', password: PASSWORD } })
    expect(response.status).toBe(409)
  })
})
