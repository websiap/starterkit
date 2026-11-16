import { describe, expect, it } from 'vitest'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// The areas are combined (src/project/config.ts): everyone lands on /app; the infaq pages stay under /admin, admins only.
const location = async (path: string, cookie = '') => (await call(path, { cookie, headers: { 'Content-Type': 'text/html' } })).headers.get('location')
async function member(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'staf', password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'staf', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'staf', password: 'Permanent-member-123!' } }))
}

describe('one app for InfaqLink', () => {
  it('lands admins on /app and serves them the infaq pages', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await location('/login', cookie)).toBe('/app')
    for (const path of ['/app', '/admin', '/admin/transaksi', '/admin/laporan', '/admin/pengaturan']) expect((await call(path, { cookie })).status).toBe(200)
  })

  it('keeps members out of the infaq pages and the admin API', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const staf = await member(admin)
    expect((await call('/app', { cookie: staf })).status).toBe(200)
    expect(await location('/admin/transaksi', staf)).toBe('/app')
    expect((await call('/api/admin/dashboard', { cookie: staf })).status).toBe(403)
  })
})

describe('public donation pages and API', () => {
  it('serve the donation document, with its own stylesheet, to anonymous visitors', async () => {
    await bootstrapAdmin()
    const page = await (await call('/', { headers: { 'Content-Type': 'text/html' } })).text()
    expect(page.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(page).toContain('/src/features/infaqlink/site/infaq.css')
    expect(page).not.toContain('/src/style.css')
    expect(page).toContain('id="infaq-data"')
    expect((await call('/api/infaq')).status).toBe(200)
    expect((await call('/api/links')).status).toBe(200)
  })

  it('keeps the admin API behind a session, and public writes behind the same Origin', async () => {
    expect((await call('/api/admin/dashboard')).status).toBe(401)
    const foreign = await call('/api/create-payment', { method: 'POST', body: { amount: 10000, flow: 'qris' }, headers: { Origin: 'https://evil.example' } })
    expect(foreign.status).toBe(403)
  })
})
