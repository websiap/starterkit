import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import type { Category, Post, Tag } from './contract'
import { admin, createPost, later, postBody, publish, publishedPost, wait } from './testing'
import { call } from '../../../tests/helpers'

const db = () => database(env)

describe('posts: fields and slugs (BLOG-02)', () => {
  it('returns field errors for invalid fields', async () => {
    const cookie = await admin()
    const response = await call('/api/admin/posts', { method: 'POST', cookie, body: { title: '', body: '', slug: 'Bukan Slug', excerpt: 'x'.repeat(301), tags: Array.from({ length: 11 }, (_, i) => `t${i}`) } })
    expect(response.status).toBe(400)
    const { fields } = await response.json<{ fields: Record<string, string> }>()
    expect(Object.keys(fields).sort()).toEqual(['body', 'excerpt', 'slug', 'tags', 'title'])
  })

  it('fills the slug from the title, makes it unique, and refuses a taken slug', async () => {
    const cookie = await admin()
    const first = await createPost(cookie, 'Halo Dunia: Édisi Pertama!')
    expect(first.slug).toBe('halo-dunia-edisi-pertama')
    expect(first.status).toBe('draft')
    const second = await createPost(cookie, 'Halo Dunia: Édisi Pertama!')
    expect(second.slug).toBe('halo-dunia-edisi-pertama-2')
    const taken = await call('/api/admin/posts', { method: 'POST', cookie, body: postBody('Lain', { slug: first.slug }) })
    expect(taken.status).toBe(400)
    expect((await taken.json<{ fields: Record<string, string> }>()).fields.slug).toContain('sudah dipakai')
  })

  it('refuses a stale save with 409 and the current post', async () => {
    const cookie = await admin()
    const post = await createPost(cookie, 'Versi')
    const saved = await call(`/api/admin/posts/${post.id}`, { method: 'PUT', cookie, body: { ...postBody('Versi baru'), updated_at: post.updated_at } })
    expect(saved.status).toBe(200)
    const fresh = await saved.json<Post>()
    expect(fresh.updated_at > post.updated_at).toBe(true)
    const stale = await call(`/api/admin/posts/${post.id}`, { method: 'PUT', cookie, body: { ...postBody('Versi lama'), updated_at: post.updated_at } })
    expect(stale.status).toBe(409)
    expect((await stale.json<{ current: Post }>()).current.title).toBe('Versi baru')
    expect((await call(`/api/admin/posts/${post.id}/publish`, { method: 'POST', cookie, body: { updated_at: post.updated_at } })).status).toBe(409)
  })

  it('derives the summary from the first paragraph when the excerpt is empty', async () => {
    const cookie = await admin()
    const post = await createPost(cookie, 'Ringkas', { body: `# Judul\n\n**Kalimat** pertama dengan [tautan](https://contoh.id). ${'kata '.repeat(60)}\n\nParagraf kedua.` })
    const visible = await publish(cookie, post)
    const list = await db().blogPublicPosts(1)
    const summary = list.items.find((item) => item.id === visible.id)!.summary
    expect(summary.startsWith('Judul')).toBe(true)
    const withExcerpt = await call(`/api/admin/posts/${post.id}`, { method: 'PUT', cookie, body: { ...postBody('Ringkas'), excerpt: 'Ringkasan sendiri.', updated_at: visible.updated_at } })
    expect(withExcerpt.status).toBe(200)
    expect((await db().blogPublicPosts(1)).items[0]!.summary).toBe('Ringkasan sendiri.')
  })
})

describe('visibility (BLOG-01, BLOG-03)', () => {
  it('keeps drafts out and shows published posts', async () => {
    const cookie = await admin()
    const draft = await createPost(cookie, 'Draf rahasia')
    expect(await db().blogPublicPost(draft.slug)).toBeNull()
    const visible = await publish(cookie, draft)
    expect(visible.state).toBe('published')
    expect((await db().blogPublicPost(draft.slug))?.title).toBe('Draf rahasia')
    const back = await call(`/api/admin/posts/${draft.id}/unpublish`, { method: 'POST', cookie, body: { updated_at: visible.updated_at } })
    const unpublished = await back.json<Post>()
    expect(unpublished.status).toBe('draft')
    expect(unpublished.published_at).toBe(visible.published_at)
    expect(await db().blogPublicPost(draft.slug)).toBeNull()
  })

  it('hides a post with a future published_at until that time, without a write', async () => {
    const cookie = await admin()
    const scheduled = await publish(cookie, await createPost(cookie, 'Terjadwal'), later(1500))
    expect(scheduled.state).toBe('scheduled')
    expect(await db().blogPublicPost(scheduled.slug)).toBeNull()
    expect((await db().blogPublicPosts(1)).total).toBe(0)
    expect((await db().blogPostStats()).scheduled).toBe(1)
    await wait(1600)
    expect((await db().blogPublicPost(scheduled.slug))?.title).toBe('Terjadwal')
    expect((await db().blogPublicPosts(1)).total).toBe(1)
  })

  it('back-dates a post and keeps the first publish time on republish', async () => {
    const cookie = await admin()
    const backdated = await publish(cookie, await createPost(cookie, 'Lama'), '2020-01-02T03:04:05.000Z')
    expect(backdated.published_at).toBe('2020-01-02T03:04:05.000Z')
    const draft = await (await call(`/api/admin/posts/${backdated.id}/unpublish`, { method: 'POST', cookie, body: { updated_at: backdated.updated_at } })).json<Post>()
    expect((await publish(cookie, draft)).published_at).toBe('2020-01-02T03:04:05.000Z')
  })

  it('lists admin states with filters', async () => {
    const cookie = await admin()
    await createPost(cookie, 'A')
    await publishedPost(cookie, 'B')
    await publish(cookie, await createPost(cookie, 'C'), later(3_600_000))
    const list = async (query: string) => (await (await call(`/api/admin/posts${query}`, { cookie })).json<{ items: Post[]; total: number }>())
    expect((await list('?state=scheduled')).items.map((post) => post.title)).toEqual(['C'])
    expect((await list('?state=draft,published')).total).toBe(2)
    expect((await list('?q=B')).items[0]!.state).toBe('published')
  })
})

describe('categories and tags', () => {
  it('creates tags on save, keeps posts when a category or tag is deleted', async () => {
    const cookie = await admin()
    const category = await (await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Catatan Harian' } })).json<Category>()
    expect(category.slug).toBe('catatan-harian')
    const duplicate = await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'catatan harian' } })
    expect(duplicate.status).toBe(400)
    const post = await publishedPost(cookie, 'Bertag', { category_id: category.id, tags: ['Kopi', 'kopi', 'Pagi Hari'] })
    expect(post.tags).toEqual(['Kopi', 'Pagi Hari'])
    const tags = await (await call('/api/admin/tags', { cookie })).json<Tag[]>()
    expect(tags.map((tag) => [tag.slug, tag.post_count])).toEqual([['kopi', 1], ['pagi-hari', 1]])
    expect((await db().blogPublicCategory('catatan-harian', 1))?.list.total).toBe(1)
    expect((await db().blogPublicTag('kopi', 1))?.list.total).toBe(1)

    expect((await call(`/api/admin/categories/${category.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/tags/${tags[0]!.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    const after = await (await call(`/api/admin/posts/${post.id}`, { cookie })).json<Post>()
    expect(after.category_id).toBeNull()
    expect(after.tags).toEqual(['Pagi Hari'])
    expect(await db().blogPublicCategory('catatan-harian', 1)).toBeNull()
  })

  it('refuses a missing category, and hides topics without a visible post', async () => {
    const cookie = await admin()
    const missing = await call('/api/admin/posts', { method: 'POST', cookie, body: postBody('X', { category_id: 999 }) })
    expect((await missing.json<{ fields: Record<string, string> }>()).fields.category_id).toBeDefined()
    const category = await (await call('/api/admin/categories', { method: 'POST', cookie, body: { name: 'Kosong' } })).json<Category>()
    await createPost(cookie, 'Hanya draf', { category_id: category.id, tags: ['rahasia'] })
    expect(await db().blogPublicCategory('kosong', 1)).toBeNull()
    expect(await db().blogPublicTag('rahasia', 1)).toBeNull()
    expect(await db().blogPublicTopics()).toEqual({ categories: [], tags: [] })
  })
})

describe('admin API access (BLOG-10)', () => {
  it('refuses anonymous callers', async () => {
    await admin()
    expect((await call('/api/admin/posts')).status).toBe(401)
    expect((await call('/api/admin/posts', { method: 'POST', body: postBody('X') })).status).toBe(401)
  })
})
