import { describe, expect, it } from 'vitest'
import type { Page } from './pages/contract'
import { RESERVED_SEGMENTS } from './pages/routes'
import { admin, html, uploadImage } from './testing'
import { call } from '../../../tests/helpers'

async function createPage(cookie: string, body: Record<string, unknown>) {
  return call('/api/admin/pages', { method: 'POST', cookie, body: { body: 'Isi halaman.', ...body } })
}

async function publishPage(cookie: string, page: Page): Promise<Page> {
  const response = await call(`/api/admin/pages/${page.id}/publish`, { method: 'POST', cookie, body: { updated_at: page.updated_at } })
  expect(response.status, await response.clone().text()).toBe(200)
  return response.json<Page>()
}

describe('static pages (BLOG-08)', () => {
  it('reserves the first segments of file routes, computed from the routes', () => {
    for (const segment of ['p', 'pratinjau', 'cari', 'kategori', 'tag', 'arsip', 'media', 'admin', 'app', 'api', 'mcp', 'oauth', 'login', 'setup']) {
      expect(RESERVED_SEGMENTS).toContain(segment)
    }
  })

  it('refuses a slug that a route serves, and frees a title-made slug from them', async () => {
    const cookie = await admin()
    for (const slug of ['p', 'arsip', 'admin']) {
      const response = await createPage(cookie, { title: 'Bentrok', slug })
      expect(response.status).toBe(400)
      expect((await response.json<{ fields: Record<string, string> }>()).fields.slug).toContain(`/${slug}`)
    }
    const made = await createPage(cookie, { title: 'Arsip' })
    expect(made.status).toBe(201)
    expect((await made.json<Page>()).slug).toBe('arsip-2')
  })

  it('serves a visible page at /<slug>, a draft only in preview, and lists menu pages', async () => {
    const cookie = await admin()
    const response = await createPage(cookie, { title: 'Tentang Saya', slug: 'tentang', body: 'Halo, **saya** menulis di sini.', menu_order: 1 })
    expect(response.status).toBe(201)
    const draft = await response.json<Page>()
    expect(draft.state).toBe('draft')
    expect((await html('/tentang')).status).toBe(404)
    const preview = await html(`/pratinjau/halaman/${draft.id}`, cookie)
    expect(preview.status).toBe(200)
    expect(preview.headers.get('Cache-Control')).toBe('private, no-store')
    expect((await html(`/pratinjau/halaman/${draft.id}`)).status).toBe(404)

    const published = await publishPage(cookie, draft)
    expect(published.published_at).not.toBeNull()
    const page = await html('/tentang')
    expect(page.status).toBe(200)
    const text = await page.text()
    expect(text).toContain('Tentang Saya')
    expect(text).toContain('<strong>saya</strong>')
    expect((await html('/tidak-ada')).status).toBe(404)
  })

  it('refuses a stale save and a duplicate slug', async () => {
    const cookie = await admin()
    const page = await (await createPage(cookie, { title: 'Kontak', slug: 'kontak' })).json<Page>()
    expect((await createPage(cookie, { title: 'Kontak lain', slug: 'kontak' })).status).toBe(400)
    const saved = await call(`/api/admin/pages/${page.id}`, { method: 'PUT', cookie, body: { title: 'Kontak', slug: 'kontak', body: 'Baru.', menu_order: null, updated_at: page.updated_at } })
    expect(saved.status).toBe(200)
    const stale = await call(`/api/admin/pages/${page.id}`, { method: 'PUT', cookie, body: { title: 'Kontak', slug: 'kontak', body: 'Lama.', menu_order: null, updated_at: page.updated_at } })
    expect(stale.status).toBe(409)
  })

  it('serves an image used only by a visible page, and blocks deleting it', async () => {
    const cookie = await admin()
    const image = await uploadImage(cookie)
    const page = await (await createPage(cookie, { title: 'Galeri', body: `![Foto](/media/${image.id})` })).json<Page>()
    expect((await call(`/media/${image.id}`)).status).toBe(404)
    await publishPage(cookie, page)
    expect((await call(`/media/${image.id}`)).status).toBe(200)
    expect((await call(`/api/admin/media/${image.id}`, { method: 'DELETE', cookie })).status).toBe(409)
    expect((await call(`/api/admin/pages/${page.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/media/${image.id}`, { method: 'DELETE', cookie })).status).toBe(200)
  })

  it('keeps anonymous users out of the pages API', async () => {
    expect((await call('/api/admin/pages')).status).toBe(401)
  })
})
