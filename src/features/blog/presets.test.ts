import { describe, expect, it } from 'vitest'
import { admin, html, publishedPost } from './testing'
import { call } from '../../../tests/helpers'

const shellClass = async (path: string) => {
  const page = await (await html(path)).text()
  return /<div class="(blog-shell[^"]*)"/.exec(page)?.[1] ?? ''
}

describe('appearance presets (BLOG-04)', () => {
  it('starts from the defaults', async () => {
    expect(await shellClass('/')).toBe('blog-shell layout-minimal accent-biru font-sans scheme-auto')
  })

  it('applies the layout, accent, font, and scheme to every public page, the 404 page included', async () => {
    const cookie = await admin()
    const post = await publishedPost(cookie, 'Tampilan')
    const changes = { 'blog.layout': 'sidebar', 'blog.accent': 'oranye', 'blog.font': 'serif', 'blog.colorScheme': 'gelap', 'blog.tagline': 'Catatan kecil' }
    expect((await call('/api/admin/settings/blog', { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
    const expected = 'blog-shell layout-sidebar accent-oranye font-serif scheme-gelap'
    for (const path of ['/', `/p/${post.slug}`, '/arsip', '/cari?q=tampilan', '/tidak-ada-di-sini']) expect(await shellClass(path), path).toBe(expected)
    const notFound = await html('/tidak-ada-di-sini')
    expect(notFound.status).toBe(404)
    const page = await notFound.text()
    expect(page).toContain('Halaman tidak ditemukan')
    expect(page).toContain('Catatan kecil')
    expect(page).toContain('class="blog-sidebar"')
  })

  it('shows menu pages in the header and social links in the footer', async () => {
    const cookie = await admin()
    const created = await (await call('/api/admin/pages', { method: 'POST', cookie, body: { title: 'Tentang', body: 'Halo.', menu_order: 1 } })).json<{ id: number; updated_at: string }>()
    await call(`/api/admin/pages/${created.id}/publish`, { method: 'POST', cookie, body: { updated_at: created.updated_at } })
    await call('/api/admin/pages', { method: 'POST', cookie, body: { title: 'Rahasia', body: 'Draf.', menu_order: 2 } })
    await call('/api/admin/settings/blog-author', { method: 'PUT', cookie, body: { changes: { 'blog.socialGithub': 'https://github.com/contoh', 'blog.socialEmail': 'saya@contoh.id' } } })
    const page = await (await html('/')).text()
    expect(page).toContain('<a href="/tentang">Tentang</a>')
    expect(page).not.toContain('Rahasia')
    expect(page).toContain('href="https://github.com/contoh"')
    expect(page).toContain('href="mailto:saya@contoh.id"')
    expect(page).toContain('href="/feed.xml"')
  })
})
