import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { memberSession } from './testing'

// The bridge is run from /admin, by admins (src/project/config.ts, src/project/filters.ts); /app is only for other accounts.
const location = async (path: string, cookie = '') => (await call(path, { cookie, headers: { 'Content-Type': 'text/html' } })).headers.get('location')

describe('the bridge lives in /admin', () => {
  it('lands admins on /admin after login and serves them the bridge pages', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await location('/login', cookie)).toBe('/admin')
    for (const path of ['/admin', '/admin/merchants', '/admin/invoices', '/admin/connection']) expect((await call(path, { cookie })).status).toBe(200)
  })

  it('keeps members out of the bridge pages and its API, and lands them on /app', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const member = await memberSession(admin)
    expect(await location('/login', member)).toBe('/app')
    expect((await call('/app', { cookie: member })).status).toBe(200)
    expect(await location('/admin', member)).toBe('/app')
    expect(await location('/admin/merchants', member)).toBe('/app')
    expect((await call('/api/admin/merchants', { cookie: member })).status).toBe(403)
  })

  it('links the public site to /admin', async () => {
    const page = await (await call('/', { headers: { 'Content-Type': 'text/html' } })).text()
    expect(page).toContain('href="/admin"')
    expect(page).not.toContain('href="/app"')
    expect(page).toContain('href="/panduan"')
  })
})
