import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import type { UserStats } from '@/features/auth/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { activeOwners, type BusinessWithStats } from './contract'
import { escapeHtml, scriptJson } from './html'
import { rupiah } from './public/shops'
import { signQrCode } from './qr'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin('admin')).cookie })

const GOOGLE = 'https://g.page/r/kopi/review'
async function addBusiness(body: Record<string, unknown> = {}, cookie = admin) {
  const response = await call('/api/businesses', { method: 'POST', cookie, body: { name: 'Kopi Sore', googleReviewUrl: GOOGLE, whatsappContact: '081234567890', ...body } })
  return { status: response.status, ...await response.json<{ id: string; slug: string }>() }
}
const save = (section: string, changes: Record<string, unknown>) => call(`/api/admin/settings/${section}`, { method: 'PUT', cookie: admin, body: { changes } })
const text = async (path: string, cookie = '') => (await call(path, { cookie })).text()

describe('values in hand-written HTML', () => {
  const NAME = `</script><script>alert(1)</script><img src=x onerror="alert('1')">\u2028&`

  it('escapes for HTML and for a script', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;')
    expect(scriptJson('</script>\u2028\u2029')).toBe('"\\u003c/script>\\u2028\\u2029"')
    expect(JSON.parse(scriptJson(NAME))).toBe(NAME)
  })

  it('never lets a business name add markup to the printed card or the rating page', async () => {
    const { id, slug } = await addBusiness({ name: NAME, gatingEnabled: true })
    const print = await text(`/app/businesses/${id}/print`, admin)
    expect(print).toContain(`<h1>${escapeHtml(NAME)}</h1>`)
    const rating = await text(`/r/${slug}`)
    expect(rating).toContain(`const businessName = ${scriptJson(NAME)};`)
    for (const page of [print, rating]) {
      expect(page).not.toContain('<img')
      expect(page).not.toContain('<script>alert')
    }
    expect(rating.match(/<\/script>/g)).toHaveLength(1)
  })

  it('escapes the Maps key on the page of a blank code', async () => {
    await save('integrations', { 'ulaslink.googleMapsApiKey': '"></script><script>alert(1)</script>' })
    const page = await text(`/q/${await signQrCode('12345678', env.QR_SECRET)}`, admin)
    expect(page).toContain('https://maps.googleapis.com/maps/api/js?key=%22%3E')
    expect(page).not.toContain('<script>alert')
  })

  it('uses PlaceAutocompleteElement with async loading and fallbacks on /q/<code>', async () => {
    await save('integrations', { 'ulaslink.googleMapsApiKey': 'kunci-contoh' })
    const page = await text(`/q/${await signQrCode('12345678', env.QR_SECRET)}`, admin)
    expect(page).toContain('https://maps.googleapis.com/maps/api/js?key=kunci-contoh&amp;loading=async&amp;v=weekly&amp;callback=__gmapsReady')
    expect(page).not.toContain('libraries=places')
    expect(page).not.toContain('places.Autocomplete')
    expect(page).toContain("importLibrary('places')")
    expect(page).toContain('PlaceAutocompleteElement')
    expect(page).toContain("includedRegionCodes: ['id']")
    expect(page).toContain('gmp-select')
    expect(page).toContain('gmp-error')
    expect(page).toContain("fields: ['displayName', 'formattedAddress', 'id']")
    expect(page).toContain('gm_authFailure')
    expect(page).toContain('onerror=')
    expect(page.indexOf('window.__gmapsReady')).toBeLessThan(page.indexOf('maps.googleapis.com/maps/api/js'))
    expect(page).toContain('id="name"')
    expect(page).toContain('id="review-url"')
    expect(page).toContain('id="wa"')
  })

  it('keeps the blank code activation form usable without a Google Maps key', async () => {
    const page = await text(`/q/${await signQrCode('12345678', env.QR_SECRET)}`, admin)
    expect(page).not.toContain('maps.googleapis.com')
    expect(page).not.toContain('id="places-box"')
    expect(page).toContain('id="name"')
    expect(page).toContain('id="review-url"')
    expect(page).toContain('id="wa"')
  })

  it('escapes the site name in the data for search engines', async () => {
    await save('site', { 'site.title': '</script><script>alert(1)</script>' })
    for (const path of ['/', '/faq']) expect(await text(path)).not.toContain('<script>alert')
  })

  it('accepts only http(s) review addresses, and opens no other one even when stored', async () => {
    for (const googleReviewUrl of ['javascript:alert(1)', ' java\nscript:alert(1)', 'data:text/html,x', 'g.page/r/kopi']) {
      expect((await addBusiness({ googleReviewUrl })).status).toBe(400)
    }
    const { id, slug } = await addBusiness({ gatingEnabled: true })
    expect((await call(`/api/businesses/${id}`, { method: 'PUT', cookie: admin, body: { googleReviewUrl: 'javascript:alert(1)' } })).status).toBe(400)
    await runInDurableObject(database(env), (_, state) => { state.storage.sql.exec("UPDATE businesses SET google_review_url = 'javascript:alert(1)'") })
    expect((await call(`/r/${slug}`)).status).toBe(404)
  })
})

describe('scan counts', () => {
  const count = async () => (await (await call('/api/businesses', { cookie: admin })).json<BusinessWithStats[]>())[0]!.scan_count
  const counted = (expected: number) => vi.waitFor(async () => expect(await count()).toBe(expected))
  /** Opens `path` like a phone does: follows the redirects that stay on this site. */
  async function visit(path: string) {
    const response = await call(path)
    const next = response.headers.get('location')
    return next?.startsWith('/') ? call(next) : response
  }

  it('counts the card of "Cetak QR" (/r/<slug>), with Review Gating off and on', async () => {
    const { id, slug } = await addBusiness()
    expect((await visit(`/r/${slug}`)).headers.get('location')).toBe(GOOGLE)
    await counted(1)
    await call(`/api/businesses/${id}`, { method: 'PUT', cookie: admin, body: { gatingEnabled: true } })
    expect((await visit(`/r/${slug}`)).status).toBe(200)
    await counted(2)
  })

  it('counts a /q code exactly once, also when it leads to /r', async () => {
    const code = await signQrCode('12345678', env.QR_SECRET)
    const { id } = await addBusiness({ qrCode: code })
    await visit(`/q/${code}`)
    await counted(1)
    await call(`/api/businesses/${id}`, { method: 'PUT', cookie: admin, body: { gatingEnabled: true } })
    expect((await visit(`/q/${code}`)).status).toBe(200)
    await counted(2)
    // A second count of the same visit would be stored by the time this later one is.
    await visit(`/q/${code}`)
    await counted(3)
  })

  it('does not count a HEAD request', async () => {
    const code = await signQrCode('12345678', env.QR_SECRET)
    const { slug } = await addBusiness({ qrCode: code })
    for (const path of [`/q/${code}`, `/r/${slug}`]) expect((await call(path, { method: 'HEAD' })).status).toBe(302)
    await visit(`/q/${code}`)
    await counted(1)
  })

  it('sends the customer on when counting fails', async () => {
    const { slug } = await addBusiness()
    await runInDurableObject(database(env), (_, state) => { state.storage.sql.exec('DROP TABLE scan_events') })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call(`/r/${slug}`)).headers.get('location')).toBe(GOOGLE)
    await vi.waitFor(() => expect(error).toHaveBeenCalled())
    error.mockRestore()
  })
})

describe('Google Maps key', () => {
  const key = async () => (await (await call('/api/places-config', { cookie: admin })).json<{ apiKey: string | null }>()).apiKey

  it('gives Tambah Bisnis the saved key, or null without one', async () => {
    expect(await key()).toBeNull()
    await save('integrations', { 'ulaslink.googleMapsApiKey': 'kunci-contoh' })
    expect(await key()).toBe('kunci-contoh')
  })
})

describe('auth.confirmAdminChanges', () => {
  it('is hidden and ignores a previously saved false value', async () => {
    expect((await call('/api/admin/users/1', { method: 'PUT', cookie: admin, body: { role: 'admin' } })).status).toBe(404)
    expect((await call('/api/admin/users/1', { method: 'DELETE', cookie: admin })).status).toBe(404)

    const listing = await (await call('/api/admin/settings', { cookie: admin })).json<{ settings: Record<string, unknown> }>()
    expect(listing.settings).not.toHaveProperty('auth.confirmAdminChanges')
    expect((await save('auth', { 'auth.confirmAdminChanges': false })).status).toBe(422)

    await runInDurableObject(database(env), (_, state) => {
      state.storage.sql.exec("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('auth.confirmAdminChanges', 'false', '2026-01-01T00:00:00.000Z', 1)")
    })
    const publicValues = await (await call('/api/auth/settings')).json<Record<string, unknown>>()
    expect(publicValues['auth.confirmAdminChanges']).toBe(true)
    const after = await (await call('/api/admin/settings', { cookie: admin })).json<{ settings: Record<string, unknown> }>()
    expect(after.settings).not.toHaveProperty('auth.confirmAdminChanges')
  })
})

describe('active owners', () => {
  it('counts neither the admin nor an owner who is switched off', async () => {
    const active = async () => activeOwners(await (await call('/api/admin/users/stats', { cookie: admin })).json<UserStats>())
    expect(await active()).toBe(0)
    await accountSession(admin, 'a')
    await accountSession(admin, 'b')
    expect(await active()).toBe(2)
    const [owner] = await (await call('/api/admin/users', { cookie: admin })).json<{ id: number }[]>()
    await call('/api/admin/users', { method: 'POST', cookie: admin, body: { action: 'active', userId: owner!.id, active: false } })
    expect(await active()).toBe(1)
  })
})

describe('public pages', () => {
  const TOKOPEDIA = 'https://www.tokopedia.com/kartu-kita'
  const SHOPEE = 'https://shopee.co.id/kartu-kita'

  it('sell nothing while no shop is filled in', async () => {
    await save('site', { 'site.title': 'Ulasan Kita' })
    await save('card-shop', { 'ulaslink.cardPrice': 'Rp49.000' })
    for (const path of ['/', '/faq', '/tidak-ada']) {
      const page = await text(path)
      expect(page).toContain('Ulasan Kita')
      expect(page).toContain('href="/login"')
      expect(page).not.toMatch(/ulaslink(?!\/)|tokopedia|shopee|pesan|Rp ?\d|og-image/i)
    }
    expect((await call('/pesan')).status).toBe(404)
    expect(await text('/sitemap.xml')).not.toContain('/pesan')
  })

  it('sell the cards of the shops that are filled in, under the name of the site', async () => {
    await save('site', { 'site.title': 'Ulasan Kita' })
    await save('card-shop', { 'ulaslink.tokopediaUrl': TOKOPEDIA })
    for (const path of ['/', '/faq']) expect(await text(path)).toContain('Pesan Kartu Ulasan Kita')
    expect(await text('/faq')).toContain('Pilih Tokopedia di halaman Pesan Kartu')
    expect(await text('/sitemap.xml')).toContain('<loc>http://example.com/pesan</loc>')
    const order = await text('/pesan')
    expect(order).toContain(`href="${TOKOPEDIA}"`)
    expect(order).not.toMatch(/shopee|per kartu|"offers"/i)

    await save('card-shop', { 'ulaslink.tokopediaUrl': '', 'ulaslink.shopeeUrl': SHOPEE, 'ulaslink.cardPrice': 'Rp75.000' })
    const other = await text('/pesan')
    expect(other).toContain(`href="${SHOPEE}"`)
    expect(other).not.toContain('Tokopedia')
    expect(other).toContain('Rp75.000 per kartu')
    expect(other).toContain('"price":"75000"')
  })

  it('refuse a shop address that is not http(s)', async () => {
    for (const address of ['javascript:alert(1)', 'tokopedia.com/kartu-kita']) {
      for (const setting of ['ulaslink.tokopediaUrl', 'ulaslink.shopeeUrl']) expect((await save('card-shop', { [setting]: address })).status).toBe(422)
    }
    expect((await call('/pesan')).status).toBe(404)
  })

  it('read an amount only from a price text that is one', () => {
    expect(['Rp49.000', 'Rp 1.250.000', '49000', 'mulai Rp49.000', 'Rp49rb', ''].map(rupiah)).toEqual(['49000', '1250000', '49000', null, null, null])
  })

  it('do not load Google Fonts from any public page', async () => {
    for (const path of ['/', '/faq', '/tidak-ada']) {
      const page = await text(path)
      expect(page, path).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i)
    }
    await save('card-shop', { 'ulaslink.tokopediaUrl': TOKOPEDIA })
    for (const path of ['/', '/faq', '/pesan']) {
      const page = await text(path)
      expect(page, path).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/i)
    }
  })
})
