import { describe, expect, it } from 'vitest'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'

const location = async (path: string, cookie = '') => (await call(path, { cookie })).headers.get('location')

/** Admin creates a member who has already replaced the temporary password. */
async function memberCookie(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'member', password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: 'Permanent-member-123!' } }))
}

describe('account screens', () => {
  it('shows only setup before the first admin exists', async () => {
    for (const path of ['/login', '/signup', '/password', '/app', '/admin/users']) expect(await location(path)).toBe('/setup')
    expect((await call('/setup')).status).toBe(200)
  })

  it('serves login, hides setup and signup (public signup off), and needs a session for password', async () => {
    await bootstrapAdmin()
    expect((await call('/login')).status).toBe(200)
    expect(await location('/setup')).toBe('/login')
    expect(await location('/signup')).toBe('/login')
    expect(await location('/password')).toBe('/login')
  })

  it('sends logged-in users from login to the app', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await location('/login', cookie)).toBe('/app')
    expect((await call('/password', { cookie })).status).toBe(200)
  })
})

describe('SPA areas', () => {
  it('sends anonymous visitors to login with a return path', async () => {
    await bootstrapAdmin()
    expect(await location('/admin/merchants')).toBe('/login?next=%2Fadmin%2Fmerchants')
    expect(await location('/admin')).toBe('/login?next=%2Fadmin')
  })

  it('sends admins to /admin, keeps members out of it, and serves /admin/merchants', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    expect(await location('/app', admin)).toBe('/admin')
    expect((await call('/admin/users', { cookie: admin })).status).toBe(200)
    expect((await call('/admin/merchants', { cookie: admin })).status).toBe(200)
    const member = await memberCookie(admin)
    expect((await call('/app', { cookie: member })).status).toBe(200)
    expect(await location('/admin', member)).toBe('/app')
    expect(await location('/admin/merchants', member)).toBe('/app')
  })

  it('loads the matching bundle and stylesheet', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const app = await (await call('/app', { cookie: await memberCookie(admin) })).text()
    expect(app).toContain('/src/app.tsx')
    expect(app).not.toContain('/src/admin.tsx')
    expect(app).toContain('/src/ui/style.css')
    const area = await (await call('/admin', { cookie: admin })).text()
    expect(area).toContain('/src/admin.tsx')
    expect(area).not.toContain('/src/app.tsx')
    const home = await (await call('/')).text()
    expect(home).toContain('/src/style.css')
    expect(home).not.toContain('<script type="module" src="/src/')
  })
})
