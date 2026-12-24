import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { installationStatus } from './contract'

describe('installer pages', () => {
  it('loads the member theme on account entry and app pages, not the admin or landing page', async () => {
    const { cookie } = await bootstrapAdmin()
    const theme = '/src/project/theme.css'
    await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.publicSignup': true } } })
    for (const path of ['/login', '/signup']) expect(await (await call(path)).text()).toContain(theme)
    const member = await (await call('/app/pasang', { cookie })).text()
    expect(member).toContain(theme)
    expect(member).toContain('/websiap.webmanifest')
    const manifest = await call('/websiap.webmanifest')
    expect(await manifest.json()).toMatchObject({ name: 'WebSIAP', start_url: '/app', icons: [
      { src: '/brand/icon-192.png', sizes: '192x192' }, { src: '/brand/icon-512.png', sizes: '512x512' },
    ] })
    for (const path of ['/', '/admin']) {
      const page = await call(path, { cookie })
      expect(page.status).toBe(200)
      expect(await page.text()).not.toContain(theme)
    }
  })

  it('distinguishes unfinished setup, failed checks and unreachable apps from a ready app', () => {
    const running = { status: 200, version: { usecase: 'resto', version: '1.0.0', commit: 'abc', migrations: [] } }
    expect(installationStatus(undefined)).toBe('Memeriksa…')
    expect(installationStatus(null)).toBe('Status belum diketahui')
    expect(installationStatus({ status: null, version: null })).toBe('Tidak bisa dihubungi')
    expect(installationStatus({ ...running, setup: true })).toBe('Belum siap digunakan')
    expect(installationStatus({ ...running, setup: false })).toBe('Aktif')
  })

  it('sends the OAuth redirect on to the installer page in /app with its query', async () => {
    const response = await call('/oauth/callback?code=abc&state=xyz')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/app/pasang?code=abc&state=xyz')
  })

  it('asks a visitor to sign in before the installer page', async () => {
    const response = await call('/app/pasang')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toMatch(/^\/(login|setup)/)
  })
})
