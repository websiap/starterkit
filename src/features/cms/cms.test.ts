// Ruang CMS (branch cms): posts, categories, and hierarchical pages. Ported from tests/smoke.mjs and tests/pages.mjs.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Category } from '@/features/cms/categories/contract'
import type { Page } from '@/features/cms/pages/contract'
import type { ListPage } from '@/features/list/contract'
import type { Post, PostStats, PostSummary } from '@/features/cms/posts/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown, headers?: Record<string, string>) =>
  call(`/api/admin/${path}`, { method, body, cookie: admin, headers })
const categories = async () => (await api('categories')).json<(Category & { post_count: number })[]>()
const article = async (id: number) => (await api(`posts/${id}`)).json<Post>()
const status = async (path: string) => (await call(path)).status
const html = async (path: string) => (await call(path)).text()

describe('access', () => {
  it('limits content APIs to admins', async () => {
    await api('users', 'POST', { username: 'member', password: PASSWORD, role: 'member' })
    const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: PASSWORD } }))
    await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'member', password: 'Permanent-member-123!' } }))
    for (const path of ['posts', 'posts/stats', 'posts/1', 'categories', 'pages']) {
      expect((await call(`/api/admin/${path}`, { cookie: member })).status).toBe(403)
      expect((await call(`/api/admin/${path}`)).status).toBe(401)
    }
  })
})

describe('posts list', () => {
  const create = async (body: Record<string, unknown>) => (await (await api('posts', 'POST', { content: 'Isi', status: 'draft', ...body })).json<Post>())
  const list = async (query = '') => (await api(`posts${query}`)).json<ListPage<PostSummary>>()
  const slugs = (page: ListPage<PostSummary>) => page.items.map(post => post.slug)

  it('pages, sorts, searches title and slug, and filters by status and category on the server', async () => {
    const news = await (await api('categories', 'POST', { name: 'Berita', slug: 'berita' })).json<Category>()
    await create({ title: 'Alpha', slug: 'a-one', status: 'published', category_id: news.id })
    await create({ title: 'Beta', slug: 'b-two' })
    await create({ title: 'Gamma', slug: 'c-three', status: 'published' })

    const all = await list()
    expect(all.total).toBe(3)
    expect(slugs(all)).toEqual(['c-three', 'b-two', 'a-one'])
    expect(all.items[0]).not.toHaveProperty('content')
    expect(slugs(await list('?sort=title&size=2&page=2'))).toEqual(['c-three'])
    expect(slugs(await list('?q=B-TW'))).toEqual(['b-two'])
    expect(slugs(await list('?q=beta'))).toEqual(['b-two'])
    expect(slugs(await list('?status=published&sort=title'))).toEqual(['a-one', 'c-three'])
    expect(slugs(await list(`?category=${news.id}`))).toEqual(['a-one'])
    expect(slugs(await list('?category=none&sort=title'))).toEqual(['b-two', 'c-three'])
    expect(slugs(await list(`?category=none,${news.id}&status=draft`))).toEqual(['b-two'])
    expect((await list('?category=999&sort=content')).total).toBe(3)
  })

  it('returns one post with its content, and reports counts for the dashboard', async () => {
    const saved = await create({ title: 'Isi panjang', slug: 'isi', content: 'Badan artikel', status: 'published' })
    await create({ title: 'Draf', slug: 'draf' })
    expect(await article(saved.id)).toMatchObject({ id: saved.id, content: 'Badan artikel' })
    expect((await api('posts/999')).status).toBe(404)
    expect((await api('posts/abc')).status).toBe(400)
    expect(await (await api('posts/stats')).json<PostStats>()).toEqual({ total: 2, published: 1, draft: 1 })
  })
})

describe('categories', () => {
  const category = { name: 'Kategori', slug: 'kategori' }

  it('validates, trims, keeps names and slugs unique, and orders by name', async () => {
    expect((await api('categories', 'POST', category, { Origin: 'https://evil.example' })).status).toBe(403)
    for (const invalid of [null, {}, { ...category, name: ' ' }, { ...category, name: 'x'.repeat(81) }, { ...category, slug: '../bad' }, { ...category, slug: 'x'.repeat(161) }]) {
      expect((await api('categories', 'POST', invalid)).status).toBe(400)
    }
    const created = await api('categories', 'POST', { name: ` ${category.name} `, slug: ` ${category.slug} ` })
    expect(created.status).toBe(201)
    const saved = await created.json<Category>()
    expect(saved).toEqual({ id: saved.id, ...category, post_count: 0 })
    expect((await api('categories', 'POST', { ...category, name: 'Lain' })).status).toBe(409)
    expect((await api('categories', 'POST', { ...category, slug: 'lain' })).status).toBe(409)
    const second = await (await api('categories', 'POST', { name: 'Zebra', slug: 'zebra' })).json<Category>()
    expect((await categories()).map(c => c.id)).toEqual([saved.id, second.id])
    expect((await api(`categories/${second.id}`, 'PUT', category)).status).toBe(409)
    for (const id of ['0', '-1', '1.5', 'abc', '9007199254740992']) {
      expect((await api(`categories/${id}`, 'PUT', category)).status).toBe(400)
      expect((await api(`categories/${id}`, 'DELETE')).status).toBe(400)
    }
    const renamed = await api(`categories/${saved.id}`, 'PUT', { name: 'Diubah', slug: 'diubah' })
    expect(await renamed.json()).toEqual({ id: saved.id, name: 'Diubah', slug: 'diubah', post_count: 0 })
  })
})

describe('posts', () => {
  const post = { title: 'Judul Uji QX', slug: 'cerita', content: 'Paragraf pertama.\n\n<script>alert("xss")</script>', status: 'draft' }

  it('validates input and category ids', async () => {
    expect((await api('posts', 'POST', post, { Origin: 'https://evil.example' })).status).toBe(403)
    for (const invalid of [{ ...post, title: ' ' }, { ...post, slug: '../bad' }, { ...post, status: 'hidden' }]) {
      expect((await api('posts', 'POST', invalid)).status).toBe(400)
    }
    for (const category_id of [0, -1, 1.5, '1', false, {}, [], Number.MAX_SAFE_INTEGER + 1]) {
      expect((await api('posts', 'POST', { ...post, category_id })).status).toBe(400)
    }
    expect((await api('posts', 'POST', { ...post, category_id: 999 })).status).toBe(400)
  })

  it('publishes, escapes, renames, reassigns, and unpublishes', async () => {
    const first = await (await api('categories', 'POST', { name: 'Satu', slug: 'satu' })).json<Category>()
    const second = await (await api('categories', 'POST', { name: 'Dua', slug: 'dua' })).json<Category>()
    const created = await api('posts', 'POST', post)
    expect(created.status).toBe(201)
    const saved = await created.json<Post>()
    expect(saved.category_id).toBeNull()
    expect((await api('posts', 'POST', post)).status).toBe(409)

    expect((await api(`posts/${saved.id}`, 'PUT', { ...post, category_id: first.id })).status).toBe(200)
    expect((await categories()).find(c => c.id === first.id)!.post_count).toBe(1)
    expect((await api(`posts/${saved.id}`, 'PUT', { ...post, category_id: '1' })).status).toBe(400)
    expect((await article(saved.id))!.category_id).toBe(first.id)
    expect(await status('/posts/cerita')).toBe(404)
    expect(await html('/')).not.toContain('Judul Uji QX')

    expect((await api(`posts/${saved.id}`, 'PUT', { ...post, status: 'published', category_id: first.id })).status).toBe(200)
    const page = await html('/posts/cerita')
    expect(page).toContain('Judul Uji QX')
    expect(page).toContain('&lt;script&gt;')
    expect(page).not.toContain('<script>alert(')
    expect(await html('/')).toContain('Judul Uji QX')

    const renamed = { ...post, slug: 'cerita-baru', title: 'Judul Baru QX', status: 'published', category_id: second.id }
    expect((await api(`posts/${saved.id}`, 'PUT', renamed)).status).toBe(200)
    expect((await categories()).find(c => c.id === second.id)!.post_count).toBe(1)
    expect(await status('/posts/cerita')).toBe(404)
    expect(await html('/posts/cerita-baru')).toContain('Judul Baru QX')

    expect((await api(`posts/${saved.id}`, 'PUT', { ...renamed, status: 'draft' })).status).toBe(200)
    expect(await status('/posts/cerita-baru')).toBe(404)
    expect((await api(`posts/${saved.id}`, 'DELETE')).status).toBe(200)
    expect((await api(`posts/${saved.id}`, 'DELETE')).status).toBe(404)
    expect((await api(`posts/${saved.id}`, 'PUT', post)).status).toBe(404)
  })

  it('keeps posts when their category is deleted', async () => {
    const category = await (await api('categories', 'POST', { name: 'Hapus', slug: 'hapus' })).json<Category>()
    const saved = await (await api('posts', 'POST', { ...post, category_id: category.id })).json<Post>()
    expect((await api(`categories/${category.id}`, 'DELETE')).status).toBe(200)
    expect((await api(`categories/${category.id}`, 'DELETE')).status).toBe(404)
    expect((await article(saved.id))!.category_id).toBeNull()
  })
})

describe('pages', () => {
  const input = (slug: string, parent_id: number | null = null, status = 'published') =>
    ({ title: slug, slug, content: '<script>unsafe()</script>\nPlain text.', parent_id, status })
  const create = async (data: ReturnType<typeof input>) => {
    const response = await api('pages', 'POST', data)
    expect(response.status, await response.clone().text()).toBe(201)
    return response.json<Page>()
  }
  const update = async (page: Page, data: ReturnType<typeof input>) =>
    expect((await api(`pages/${page.id}`, 'PUT', data)).status).toBe(200)
  const breadcrumbLinks = (body: string) =>
    [...(body.match(/<nav[^>]*aria-label="Breadcrumb"[^>]*>(.*?)<\/nav>/s)?.[1] ?? '').matchAll(/href="([^"]*)"/g)].map(m => m[1])

  it('builds hierarchical URLs and breadcrumbs with escaped content', async () => {
    const parent = await create({ ...input('about'), title: 'About & company' })
    const child = await create(input('history', parent.id))
    const grandchild = await create(input('early', child.id))
    expect(child.path).toBe('/about/history')
    const body = await html(grandchild.path)
    expect(body).toContain('&lt;script&gt;unsafe()&lt;/script&gt;')
    expect(breadcrumbLinks(body)).toEqual(['/', parent.path, child.path])
    expect(body).toContain('About &amp; company')
    expect(body).toMatch(/aria-current="page">early<\/span>/)
  })

  it('rejects conflicts, cycles, parent deletion, and reserved root slugs', async () => {
    const parent = await create(input('about'))
    const child = await create(input('history', parent.id))
    const grandchild = await create(input('early', child.id))
    const other = await create(input('other'))
    await create(input('history', other.id))
    expect((await api('pages', 'POST', input('about'))).status).toBe(409)
    expect((await api('pages', 'POST', input('history', parent.id))).status).toBe(409)
    expect((await api(`pages/${parent.id}`, 'PUT', input('about', grandchild.id))).status).toBe(409)
    expect((await api(`pages/${parent.id}`, 'DELETE')).status).toBe(409)
    for (const slug of ['admin', 'api', 'app', 'assets', 'login', 'notes', 'password', 'posts', 'setup', 'signup', 'src']) {
      expect((await api('pages', 'POST', input(slug))).status).toBe(409)
    }
  })

  it('inherits publication from ancestors and moves descendants with their parent', async () => {
    const parent = await create(input('about'))
    const child = await create(input('history', parent.id))
    await create(input('early', child.id))
    const other = await create(input('other'))
    await update(parent, input('about', null, 'draft'))
    expect(await status(child.path)).toBe(404)
    const listed = await (await api('pages')).json<Page[]>()
    expect(listed.find(p => p.id === child.id)).toMatchObject({ status: 'published', effective_published: false })
    await update(parent, input('about-renamed'))
    expect(await status(child.path)).toBe(404)
    expect(await status('/about-renamed/history/early')).toBe(200)
    await update(child, input('moved', other.id))
    expect(await status('/about-renamed/history/early')).toBe(404)
    expect(breadcrumbLinks(await html('/other/moved/early'))).toEqual(['/', other.path, '/other/moved'])
  })

  it('does not serve pages under the SPA prefixes', async () => {
    expect(await status('/app/anything')).toBe(302)
    expect(await status('/admin/anything')).toBe(302)
  })
})
