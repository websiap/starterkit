import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { BusinessWithStats } from './contract'
import { escapeHtml, scriptJson } from './html'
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

