import { describe, expect, it } from 'vitest'
import { admin, createPost, html, later, publish, publishedPost } from './testing'
import { call } from '../../../tests/helpers'

describe('public pages (BLOG-01, BLOG-03)', () => {
  it('shows a published post with its category, tags, and neighbours; drafts answer 404', async () => {
    const cookie = await admin()
    const category = await (await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Jalan-jalan' } })).json<{ id: number }>()
    const older = await publishedPost(cookie, 'Pertama', { category_id: category.id, tags: ['Kopi'] })
    const newer = await publishedPost(cookie, 'Kedua & <Ketiga>')
    const draft = await createPost(cookie, 'Masih draf')

    const home = await html('/')
    expect(home.status).toBe(200)
    expect(home.headers.get('Cache-Control')).toBe('public, max-age=60')
    const homeHtml = await home.text()
    expect(homeHtml.indexOf('Kedua &amp; &lt;Ketiga&gt;')).toBeLessThan(homeHtml.indexOf('Pertama'))
    expect(homeHtml).not.toContain('Masih draf')

    const page = await (await html(`/p/${older.slug}`)).text()
    expect(page).toContain('<h1>Pertama</h1>')
    expect(page).toContain('href="/kategori/jalan-jalan"')
    expect(page).toContain('href="/tag/kopi"')
    expect(page).toContain(`href="/p/${newer.slug}"`)
    expect(page).toContain('"@type":"BlogPosting"')

    expect((await html(`/p/${draft.slug}`)).status).toBe(404)
    expect((await html('/kategori/jalan-jalan')).status).toBe(200)
    expect((await html('/tag/kopi')).status).toBe(200)
    expect((await html('/tag/tidak-ada')).status).toBe(404)
    expect((await html('/?halaman=2')).status).toBe(404)
    expect((await html('/?halaman=abc')).status).toBe(404)
  })

  it('keeps a scheduled post off the list, its page, its category, and the archive', async () => {
    const cookie = await admin()
    const category = await (await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Nanti' } })).json<{ id: number }>()
    const scheduled = await publish(cookie, await createPost(cookie, 'Rahasia masa depan', { category_id: category.id, tags: ['besok'] }), later(3_600_000))
    expect((await (await html('/')).text())).not.toContain('Rahasia masa depan')
    expect((await (await html('/arsip')).text())).not.toContain('Rahasia masa depan')
    expect((await html(`/p/${scheduled.slug}`)).status).toBe(404)
    expect((await html('/kategori/nanti')).status).toBe(404)
    expect((await html('/tag/besok')).status).toBe(404)
  })

  it('paginates by blog.postsPerPage', async () => {
    const cookie = await admin()
    expect((await call('/api/admin/settings/blog', { method: 'PUT', cookie, body: { changes: { 'blog.postsPerPage': 5 } } })).status).toBe(200)
    for (let i = 1; i <= 6; i++) await publishedPost(cookie, `Artikel ${i}`)
    const first = await (await html('/')).text()
    expect(first).toContain('Halaman 1 dari 2')
    expect(first).toContain('href="/?halaman=2"')
    const second = await (await html('/?halaman=2')).text()
    expect(second).toContain('Artikel 1')
    expect(second).not.toContain('Artikel 6')
  })
})

describe('archive and time zone (BLOG-12)', () => {
  it('groups a post at 23:30 WIB on the last day of a month into the next month under WIT', async () => {
    const cookie = await admin()
    // 31 January 2026, 23:30 WIB = 16:30 UTC = 1 February 2026, 01:30 WIT.
    await publish(cookie, await createPost(cookie, 'Tengah malam'), '2026-01-31T23:30:00+07:00')
    expect(await (await html('/arsip')).text()).toContain('Januari 2026')
    expect((await call('/api/admin/settings/blog', { method: 'PUT', cookie, body: { changes: { 'blog.timeZone': 'Asia/Jayapura' } } })).status).toBe(200)
    const archive = await (await html('/arsip')).text()
    expect(archive).toContain('Februari 2026')
    expect(archive).not.toContain('Januari 2026')
    expect(archive).toContain('1 Februari 2026')
  })
})

describe('preview (BLOG-10, BLOG-11)', () => {
  it('shows a draft to an admin, private and not indexed; anyone else gets 404', async () => {
    const cookie = await admin()
    const draft = await createPost(cookie, 'Draf pratinjau')
    const response = await html(`/pratinjau/${draft.id}`, cookie)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(response.headers.get('X-Robots-Tag')).toContain('noindex')
    const body = await response.text()
    expect(body).toContain('<h1>Draf pratinjau</h1>')
    expect(body).toContain('<meta name="robots" content="noindex, nofollow"/>')
    const anonymous = await html(`/pratinjau/${draft.id}`)
    expect(anonymous.status).toBe(404)
    expect(anonymous.headers.get('Cache-Control')).toBe('private, no-store')
    expect((await html('/pratinjau/99999', cookie)).status).toBe(404)
  })

  it('keeps anonymous users out of the admin and signup', async () => {
    await admin()
    expect((await html('/admin')).status).toBe(302)
    expect((await html('/admin/posts')).headers.get('location')).toContain('/login')
    expect((await html('/signup')).status).toBe(302)
  })
})

describe('markdown on the public page (BLOG-05)', () => {
  it('escapes raw HTML in a published post', async () => {
    const cookie = await admin()
    const post = await publishedPost(cookie, 'Aman', { body: 'Teks <script>alert(1)</script> [x](javascript:alert(1))' })
    const page = await (await html(`/p/${post.slug}`)).text()
    expect(page).not.toContain('<script>alert(1)</script>')
    expect(page).not.toContain('href="javascript:')
  })
})
