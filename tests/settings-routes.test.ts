import { describe, expect, it } from 'vitest'
import type { SettingsMap } from '@/features/settings/contract'
import { APP_NAME } from '@/app.config'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'

type Listing = { settings: SettingsMap }

async function member(admin: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username: 'alice', password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'Permanent-member-123!' } }))
}

const put = (cookie: string, section: string, body: unknown) => call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body })

describe('first real settings', () => {
  it('lists auth.publicSignup and site.title with their defaults for an admin', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/settings', { cookie })
    expect(response.status).toBe(200)
    const { settings } = await response.json<Listing>()
    expect(settings['auth.publicSignup']).toEqual({ value: false, isDefault: true, updated_at: null, updated_by: null })
    expect(settings['site.title']).toMatchObject({ value: APP_NAME, isDefault: true })
  })
})

describe('GET /api/admin/settings', () => {
  it('is admin only', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/settings')).status).toBe(401)
    expect((await call('/api/admin/settings', { cookie: await member(cookie) })).status).toBe(403)
  })
})

describe('PUT /api/admin/settings/:section', () => {
  it('saves a section and returns its fresh state', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await put(cookie, 'site', { changes: { 'site.title': '  Ruang  ' } })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ settings: { 'site.title': { value: 'Ruang', isDefault: false, updated_by: 'owner' } } })
    const listing = await (await call('/api/admin/settings', { cookie })).json<Listing>()
    expect(listing.settings['site.title']).toMatchObject({ value: 'Ruang' })
  })

  it('answers 422 with errors keyed by setting and saves nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await put(cookie, 'site', { changes: { 'site.title': '   ' } })
    expect(response.status).toBe(422)
    const body = await response.json<{ errors: Record<string, string> }>()
    expect(Object.keys(body.errors)).toEqual(['site.title'])
    const listing = await (await call('/api/admin/settings', { cookie })).json<Listing>()
    expect(listing.settings['site.title']).toMatchObject({ value: APP_NAME, isDefault: true })
  })

  it('rejects enabling public signup without saving it', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await put(cookie, 'auth', { changes: { 'auth.publicSignup': true } })
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({ errors: { 'auth.publicSignup': expect.any(String) } })
    const listing = await (await call('/api/admin/settings', { cookie })).json<Listing>()
    expect(listing.settings['auth.publicSignup']).toMatchObject({ value: false, isDefault: true })
  })

  it('resets a key to its default with null', async () => {
    const { cookie } = await bootstrapAdmin()
    await put(cookie, 'site', { changes: { 'site.title': 'Ruang' } })
    const response = await put(cookie, 'site', { changes: { 'site.title': null } })
    expect(await response.json()).toMatchObject({ settings: { 'site.title': { value: APP_NAME, isDefault: true } } })
  })

  it('answers 404 for an unknown section and 400 for a bad body', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await put(cookie, 'nowhere', { changes: {} })).status).toBe(404)
    expect((await put(cookie, 'site', { nothing: 1 })).status).toBe(400)
    expect((await put(cookie, 'site', { changes: ['x'] })).status).toBe(400)
    expect((await call('/api/admin/settings/site', { method: 'PUT', cookie, body: [1] })).status).toBe(400)
  })

  it('refuses members and anonymous callers, and a key from another section', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await put(await member(cookie), 'site', { changes: { 'site.title': 'X' } })).status).toBe(403)
    expect((await put('', 'site', { changes: { 'site.title': 'X' } })).status).toBe(401)
    const wrong = await put(cookie, 'site', { changes: { 'auth.publicSignup': true } })
    expect(wrong.status).toBe(422)
  })

  it('refuses a write from another origin', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: {} }, headers: { Origin: 'https://evil.example' } })
    expect(response.status).toBe(403)
  })
})

describe('GET /api/auth/settings', () => {
  it('is public and returns only public setting values, not an /api/auth/:action 404', async () => {
    const response = await call('/api/auth/settings')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ 'site.title': APP_NAME, 'auth.publicSignup': false })
  })

  it('reflects a saved value', async () => {
    const { cookie } = await bootstrapAdmin()
    await put(cookie, 'site', { changes: { 'site.title': 'Ruang' } })
    expect(await (await call('/api/auth/settings')).json()).toEqual({ 'site.title': 'Ruang', 'auth.publicSignup': false })
  })

  it('does not send cache headers that allow storing', async () => {
    expect((await call('/api/auth/settings')).headers.get('Cache-Control')).toBe('no-store')
  })
})
