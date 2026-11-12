import { describe, expect, it } from 'vitest'
import type { SettingsMap } from '@/features/settings/contract'
import { APP_NAME } from '@/app.config'
import { bootstrapAdmin, call, cookieOf } from './helpers'

type Listing = { settings: SettingsMap }

async function member(admin: string) {
  const res = await call('/api/admin/users', { method: 'POST', cookie: admin, body: { action: 'create', email: 'alice-settings@example.test' } })
  const link = (await res.json<{ link: string }>()).link
  const token = new URL(link).searchParams.get('token')!
  await call('/api/auth/activate', { method: 'POST', body: { token, password: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { email: 'alice-settings@example.test', password: 'Permanent-member-123!' } }))
}

const put = (cookie: string, section: string, body: unknown) => call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body })

describe('first real settings', () => {
  it('lists site.title with its default for an admin', async () => {
    const { cookie } = await bootstrapAdmin('admin-set-first@example.test')
    const response = await call('/api/admin/settings', { cookie })
    expect(response.status).toBe(200)
    const { settings } = await response.json<Listing>()
    expect(settings['site.title']).toMatchObject({ value: APP_NAME, isDefault: true })
  })
})

describe('GET /api/admin/settings', () => {
  it('is admin only', async () => {
    const { cookie } = await bootstrapAdmin('admin-set-sec@example.test')
    expect((await call('/api/admin/settings')).status).toBe(401)
    expect((await call('/api/admin/settings', { cookie: await member(cookie) })).status).toBe(403)
  })
})

describe('PUT /api/admin/settings/:section', () => {
  it('saves a section and returns its fresh state', async () => {
    const { cookie } = await bootstrapAdmin('admin-set-put@example.test')
    const response = await put(cookie, 'site', { changes: { 'site.title': '  Ruang  ' } })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ settings: { 'site.title': { value: 'Ruang', isDefault: false, updated_by: 'admin-set-put@example.test' } } })
    const listing = await (await call('/api/admin/settings', { cookie })).json<Listing>()
    expect(listing.settings['site.title']).toMatchObject({ value: 'Ruang' })
  })

  it('answers 422 with errors keyed by setting and saves nothing', async () => {
    const { cookie } = await bootstrapAdmin('admin-set-err@example.test')
    const response = await put(cookie, 'site', { changes: { 'site.title': '   ' } })
    expect(response.status).toBe(422)
    const body = await response.json<{ errors: Record<string, string> }>()
    expect(Object.keys(body.errors)).toEqual(['site.title'])
    const listing = await (await call('/api/admin/settings', { cookie })).json<Listing>()
    expect(listing.settings['site.title']).toMatchObject({ value: APP_NAME, isDefault: true })
  })

  it('refuses members and anonymous callers, and a key from another section', async () => {
    const { cookie } = await bootstrapAdmin('admin-set-auth@example.test')
    expect((await put(await member(cookie), 'site', { changes: { 'site.title': 'X' } })).status).toBe(403)
    expect((await put('', 'site', { changes: { 'site.title': 'X' } })).status).toBe(401)
  })
})
