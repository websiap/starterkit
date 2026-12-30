import { afterEach, describe, expect, it, vi } from 'vitest'
import { invalidatePublicSettings } from '@/features/settings/read'
import { PASSWORD, call } from '../../../tests/helpers'
import { office, withSql } from './test-kit'

// Google login is not offered: accounts are phone numbers (src/project/settings.overrides.ts).
const GOOGLE = {
  auth: { 'auth.loginMode': 'google-only' },
  'auth-google': { 'auth.googleEnabled': true, 'auth.googleClientId': 'kantor.apps.googleusercontent.com', 'auth.googleClientSecret': 'rahasia-google' },
}

describe('Google login', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('is not in the settings, and the API refuses to switch it on', async () => {
    const o = await office()
    const { settings } = await (await o.get('/api/admin/settings')).json<{ settings: Record<string, unknown> }>()
    expect(settings).toHaveProperty(['auth.confirmAdminChanges'])
    for (const [section, changes] of Object.entries(GOOGLE)) {
      for (const [key, value] of Object.entries(changes)) {
        expect(settings).not.toHaveProperty([key])
        expect((await o.put(`/api/admin/settings/${section}`, { changes: { [key]: value } })).status).toBe(422)
      }
    }
  })

  it('gives the phone login back where 0.1.0 had switched it on, Google-only too', async () => {
    const o = await office()
    expect((await o.post('/api/admin/users', { username: '081234567890', password: PASSWORD, role: 'member' })).ok).toBe(true)
    // What 0.1.0 stored. The secret cannot be read here; it must not be asked for either.
    await withSql((sql) => {
      for (const [key, value] of Object.entries({ ...GOOGLE.auth, ...GOOGLE['auth-google'] })) sql.exec("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, '2026-12-26T00:00:00Z')", key, JSON.stringify(value))
      invalidatePublicSettings(sql)
    })
    expect((await call('/api/auth/login', { method: 'POST', body: { username: '0812-3456-7890', password: PASSWORD } })).status).toBe(200)
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.loginMode': 'password' })
    expect(await (await call('/api/auth/me')).json()).not.toMatchObject({ google: true })
    expect((await call('/api/auth/google/start')).headers.get('location') ?? '').not.toContain('accounts.google.com')
  })
})
