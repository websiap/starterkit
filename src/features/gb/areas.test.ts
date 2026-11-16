import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { memberSession } from './testing'

// The areas are combined (src/project/config.ts): everyone lands on /app; the bridge's pages stay under /admin, admins only.
const location = async (path: string, cookie = '') => (await call(path, { cookie, headers: { 'Content-Type': 'text/html' } })).headers.get('location')

describe('one app for the bridge', () => {
  it('lands admins on /app after login and serves them the bridge pages', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await location('/login', cookie)).toBe('/app')
    for (const path of ['/app', '/admin', '/admin/merchants', '/admin/invoices', '/admin/connection']) expect((await call(path, { cookie })).status).toBe(200)
  })

  it('keeps members out of the bridge pages and its API', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const member = await memberSession(admin)
    expect((await call('/app', { cookie: member })).status).toBe(200)
    expect(await location('/admin/merchants', member)).toBe('/app')
    expect((await call('/api/admin/merchants', { cookie: member })).status).toBe(403)
  })

  it('links the public site to /app', async () => {
    const page = await (await call('/', { headers: { 'Content-Type': 'text/html' } })).text()
    expect(page).toContain('href="/app"')
    expect(page).toContain('href="/panduan"')
  })
})
