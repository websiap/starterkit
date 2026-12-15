import { afterEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { installationStatus, type Release } from './contract'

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
    await env.RELEASES.put('resto/1.0.0/resto-1.0.0.json', JSON.stringify({ ...release, r2Buckets: [{ binding: 'FILES', bucketName: 'berkas' }] }))
    const { cookie } = await bootstrapAdmin()
    const before = await (await call('/')).text()
    expect(before).toContain('/brand/logo-websiap.svg')
    expect(before).toContain('aria-label="WebSIAP, beranda"')
    expect(before).not.toContain('Kasir Resto') // not published yet
    expect(before).toContain('Aplikasi pertama sedang disiapkan')
    await call('/api/admin/releases/resto', { method: 'PUT', cookie, body: { visible: true, offered_version: '1.0.0', title: null, description: null, sort: 0, featured: false, icon: 'utensils' } })

    const visitor = await call('/')
    expect(visitor.status).toBe(200)
    const page = await visitor.text()
    expect(page).toContain('Kasir Resto')
    expect(page).toContain('Catat pesanan per meja.')
    const card = page.slice(page.indexOf('Catat pesanan per meja.'), page.indexOf('Pasang Kasir Resto'))
    expect(card).toContain('metode pembayaran')
    expect(page).not.toContain('kami tidak bisa membaca token')
    expect(page).toContain(`href="/login?next=${encodeURIComponent('/app/pasang?app=resto')}"`)
    expect(page).not.toContain('href="/signup"') // signup is closed by default

    const signedIn = await (await call('/', { cookie })).text()
    expect(signedIn).toContain('href="/app/pasang?app=resto"')
    expect(signedIn).toContain('Aplikasi saya')
  })

  it('groups the catalog by pinned tags with links, allows multiple tags per app, and filters by unpinned tags', async () => {
    const { cookie } = await bootstrapAdmin()
    await call('/api/admin/tags', { method: 'POST', cookie, body: { name: 'Keuangan', slug: 'keuangan', pinned: false } })
    const publish = async (usecase: string, title: string, tags: string[]) => {
      await env.RELEASES.put(`${usecase}/1.0.0/${usecase}-1.0.0.json`, JSON.stringify({ ...release, usecase, title, workerName: usecase }))
      await call(`/api/admin/releases/${usecase}`, { method: 'PUT', cookie, body: { visible: true, offered_version: '1.0.0', title: null, description: null, sort: 0, featured: false, icon: 'store', tags } })
    }
    await publish('resto', 'Kasir Resto', ['usaha', 'keuangan'])
    const onePinned = await (await call('/')).text()
    expect(onePinned).not.toContain('class="chips"') // one pinned tag: no filter bar yet
    expect(onePinned).toContain('href="/?tag=keuangan#aplikasi"') // card tag link still appears

    await publish('keluarga', 'Agenda Keluarga', ['keluarga', 'keuangan'])

    const all = await (await call('/')).text()
    expect(all).toContain('class="chip" href="/?tag=usaha#aplikasi"')
    expect(all).toContain('class="chip" href="/?tag=keluarga#aplikasi"')
    expect(all).not.toContain('tag=pendidikan') // no app in it
    expect(all).not.toContain('class="chip" href="/?tag=keuangan#aplikasi"') // unpinned: not in main filter bar by default
    expect(all).toContain('Kasir Resto')
    expect(all).toContain('Agenda Keluarga')
    expect(all).not.toContain('Perlu penyimpanan berkas (R2)')

    // Multi-tag app appears under both tags, and legacy ?kategori= still works
    await publish('iuran', 'Iuran Warga', ['komunitas', 'usaha'])
    const business = await (await call('/?tag=usaha')).text()
    expect(business).toContain('Kasir Resto')
    expect(business).toContain('Iuran Warga')
    expect(business).not.toContain('Agenda Keluarga')

    const family = await (await call('/?kategori=keluarga')).text()
    expect(family).toContain('Agenda Keluarga')
    expect(family).not.toContain('Kasir Resto')

    // Filtering by an unpinned tag shows matching apps and surfaces the active tag chip + Semua
    const finance = await (await call('/?tag=keuangan')).text()
    expect(finance).toContain('Kasir Resto')
    expect(finance).toContain('Agenda Keluarga')
    expect(finance).not.toContain('Iuran Warga')
    expect(finance).toContain('class="chip" href="/?tag=keuangan#aplikasi"')

    // Unknown tag falls back to showing all
    expect(await (await call('/?tag=hobi')).text()).toContain('Kasir Resto')
  })
})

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
