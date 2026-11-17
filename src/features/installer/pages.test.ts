import { afterEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { Release } from './contract'

afterEach(async () => {
  const listed = await env.RELEASES.list()
  if (listed.objects.length) await env.RELEASES.delete(listed.objects.map(object => object.key))
})

describe('landing page', () => {
  const release: Release = {
    format: 1, usecase: 'resto', version: '1.0.0', commit: 'abc', title: 'Kasir Resto', description: 'Catat pesanan per meja.', workerName: 'resto',
    migrations: [], secrets: [], r2Buckets: [], durableObjects: [], worker: { gzipBytes: 1, freePlan: true },
  }

  it('lists the published apps, with installing through sign-in for a visitor and straight to /app when signed in', async () => {
    await env.RELEASES.put('resto/1.0.0/resto-1.0.0.json', JSON.stringify(release))
    const { cookie } = await bootstrapAdmin()
    const before = await (await call('/')).text()
    expect(before).not.toContain('Kasir Resto') // not published yet
    expect(before).toContain('Aplikasi pertama sedang disiapkan')
    await call('/api/admin/releases/resto', { method: 'PUT', cookie, body: { visible: true, offered_version: '1.0.0', title: null, description: null, sort: 0, featured: false, icon: 'utensils' } })

    const visitor = await call('/')
    expect(visitor.status).toBe(200)
    const page = await visitor.text()
    expect(page).toContain('Kasir Resto')
    expect(page).toContain('Catat pesanan per meja.')
    expect(page).toContain(`href="/login?next=${encodeURIComponent('/app/pasang?app=resto')}"`)
    expect(page).not.toContain('href="/signup"') // signup is closed by default

    const signedIn = await (await call('/', { cookie })).text()
    expect(signedIn).toContain('href="/app/pasang?app=resto"')
    expect(signedIn).toContain('Aplikasi saya')
  })
})

describe('installer pages', () => {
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
