import { describe, expect, it } from 'vitest'
import type { Page } from './pages/contract'
import { admin, createPost, later, publish, publishedPost, uploadImage, wait } from './testing'
import { call, ORIGIN } from '../../../tests/helpers'

const text = async (path: string) => {
  const response = await call(path)
  expect(response.status).toBe(200)
  return { response, body: await response.text() }
}
const locs = (sitemap: string) => [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!.replace(ORIGIN, '')).sort()

describe('feed, sitemap, robots (BLOG-06, BLOG-03)', () => {
  it('serves RSS 2.0 with absolute links, images, and the full body of visible posts only', async () => {
    const cookie = await admin()
    const image = await uploadImage(cookie, 'Kebun teh')
    await publishedPost(cookie, 'Ke kebun <teh>', { body: `Lihat [arsip](/arsip).\n\n![Kebun](/media/${image.id})\n\n]]> aman`, category_id: null, cover_id: image.id, cover_alt: 'Sampul' })
    await createPost(cookie, 'Masih draf')
    await publish(cookie, await createPost(cookie, 'Nanti saja'), later(1200))

    const { response, body } = await text('/feed.xml')
    expect(response.headers.get('Content-Type')).toContain('application/rss+xml')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=300')
    expect(body).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/)
    expect(body).toContain('<title>Ke kebun &lt;teh&gt;</title>')
    expect(body).toContain(`<link>${ORIGIN}/p/ke-kebun-teh</link>`)
    expect(body).toContain(`href="${ORIGIN}/arsip"`)
    expect(body).toContain(`src="${ORIGIN}/media/${image.id}"`)
    expect(body).toContain(']]&gt; aman')
    expect(body).not.toContain('Masih draf')
    expect(body).not.toContain('Nanti saja')
    expect(body.match(/<item>/g)).toHaveLength(1)
    await wait(1300)
    expect((await text('/feed.xml')).body).toContain('Nanti saja')
  })

  it('lists exactly the visible posts and pages, and the categories and tags with a visible post', async () => {
    const cookie = await admin()
    const category = await (await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Kuliner' } })).json<{ id: number }>()
    await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Kosong' } })
    await publishedPost(cookie, 'Sate', { category_id: category.id, tags: ['makan'] })
    await createPost(cookie, 'Draf', { tags: ['rahasia'] })
    await publish(cookie, await createPost(cookie, 'Terjadwal', { tags: ['nanti'] }), later(60_000))
    const page = await (await call('/api/admin/pages', { method: 'POST', cookie, body: { title: 'Tentang', body: 'Halo.' } })).json<Page>()
    await call(`/api/admin/pages/${page.id}/publish`, { method: 'POST', cookie, body: { updated_at: page.updated_at } })
    await call('/api/admin/pages', { method: 'POST', cookie, body: { title: 'Kontak', body: 'Draf.' } })

    const { response, body } = await text('/sitemap.xml')
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    expect(locs(body)).toEqual(['/', '/kategori/kuliner', '/p/sate', '/tag/makan', '/tentang'].sort())
  })

  it('names the sitemap in robots.txt and links the feed from the head', async () => {
    const { body } = await text('/robots.txt')
    expect(body).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
    expect(body).toContain('Disallow: /admin')
    const home = await (await call('/', { headers: { Accept: 'text/html' } })).text()
    expect(home).toContain(`<link rel="alternate" type="application/rss+xml" title="Blog" href="${ORIGIN}/feed.xml"/>`)
  })
})
