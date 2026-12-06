import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import type { MediaItem } from './media/contract'
import type { Post } from './contract'
import { admin, createPost, html, PNG, publish, uploadFile, uploadImage } from './testing'
import { call } from '../../../tests/helpers'

describe('media library (BLOG-07)', () => {
  it('stores images by their bytes and refuses anything else', async () => {
    const cookie = await admin()
    const item = await uploadImage(cookie, 'Kucing tidur')
    expect(item).toMatchObject({ contentType: 'image/png', alt: 'Kucing tidur', url: `/media/${item.id}`, uses: 0 })
    const html = new TextEncoder().encode('<svg onload="alert(1)"></svg>')
    expect((await uploadFile(cookie, html, 'kucing.png')).status).toBe(415)
    expect((await uploadFile(cookie, PNG, 'x.png', 'image/png', 'a'.repeat(201))).status).toBe(400)
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(PNG)
    expect((await uploadFile(cookie, big)).status).toBe(413)
  })

  it('blocks deleting an image a post uses, in any status, and shows where', async () => {
    const cookie = await admin()
    const cover = await uploadImage(cookie)
    const inBody = await uploadImage(cookie)
    const unused = await uploadImage(cookie)
    const post = await createPost(cookie, 'Bergambar', { cover_id: cover.id, cover_alt: 'Sampul', body: `Lihat ![b](/media/${inBody.id}) dan ![x](/media/99999).` })
    for (const used of [cover, inBody]) {
      const response = await call(`/api/admin/media/${used.id}`, { method: 'DELETE', cookie })
      expect(response.status).toBe(409)
      expect((await response.json<{ usedBy: { title: string }[] }>()).usedBy).toEqual([{ owner: 'post', id: post.id, title: 'Bergambar' }])
    }
    expect((await (await call(`/api/admin/media/${cover.id}`, { cookie })).json<MediaItem>()).uses).toBe(1)
    expect((await call(`/api/admin/media/${unused.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/media/${unused.id}`, { cookie })).status).toBe(404)

    // Removing the image from the post frees it.
    const saved = await call(`/api/admin/posts/${post.id}`, { method: 'PUT', cookie, body: { title: 'Bergambar', body: 'Tanpa gambar.', updated_at: post.updated_at } })
    expect(saved.status).toBe(200)
    expect((await call(`/api/admin/media/${cover.id}`, { method: 'DELETE', cookie })).status).toBe(200)
  })

  it('refuses a missing cover', async () => {
    const cookie = await admin()
    const response = await call('/api/admin/posts', { method: 'POST', cookie, body: { title: 'X', body: 'Y', cover_id: 4242 } })
    expect((await response.json<{ fields: Record<string, string> }>()).fields.cover_id).toBeDefined()
  })

  it('serves an image only for visible content, or to an admin', async () => {
    const cookie = await admin()
    const image = await uploadImage(cookie)
    const loose = await uploadImage(cookie)
    const draft = await createPost(cookie, 'Draf bergambar', { body: `![a](/media/${image.id})` })
    expect((await html(`/media/${image.id}`)).status).toBe(404)
    const forAdmin = await html(`/media/${image.id}`, cookie)
    expect(forAdmin.status).toBe(200)
    expect(forAdmin.headers.get('Cache-Control')).toBe('private, no-store')
    expect(forAdmin.headers.get('Content-Type')).toBe('image/png')

    const scheduled = await publish(cookie, draft, new Date(Date.now() + 3_600_000).toISOString())
    expect((await html(`/media/${image.id}`)).status).toBe(404)
    const now = await publish(cookie, (await (await call(`/api/admin/posts/${scheduled.id}/unpublish`, { method: 'POST', cookie, body: { updated_at: scheduled.updated_at } })).json<Post>()), new Date(Date.now() - 1000).toISOString())
    expect(now.state).toBe('published')
    const visible = await html(`/media/${image.id}`)
    expect(visible.status).toBe(200)
    expect(visible.headers.get('Cache-Control')).toContain('immutable')
    expect(visible.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect((await html(`/media/${loose.id}`)).status).toBe(404)
  })

  it('updates alt text and checks records against the bucket', async () => {
    const cookie = await admin()
    const image = await uploadImage(cookie)
    const updated = await call(`/api/admin/media/${image.id}`, { method: 'PUT', cookie, body: { alt: 'Teks baru' } })
    expect((await updated.json<MediaItem>()).alt).toBe('Teks baru')
    const check = await (await call('/api/admin/media/check', { cookie })).json<{ records: number; missing: unknown[] }>()
    expect(check.records).toBe(1)
    expect(check.missing).toEqual([])
  })
})

describe('recovery', () => {
  it('reports records without bytes and objects without records', async () => {
    const cookie = await admin()
    const kept = await uploadImage(cookie)
    const lost = await uploadImage(cookie)
    const record = await (await call('/api/admin/media/check', { cookie })).json<{ missing: { id: number; key: string }[] }>()
    expect(record.missing).toEqual([])
    // Lose one object, and leave an orphan behind.
    const lostKey = (await database(env).blogMediaKeys()).find((row) => row.id === lost.id)!.key
    await env.MEDIA.delete(lostKey)
    await env.MEDIA.put('media/orphan', PNG)
    const check = await (await call('/api/admin/media/check', { cookie })).json<{ records: number; objects: number; missing: { id: number }[]; orphans: string[] }>()
    // The bucket is shared by the tests of this file (each test gets an empty database, not an empty bucket).
    expect(check.records).toBe(2)
    expect(check.orphans).toContain('media/orphan')
    expect(check.missing.map((row) => row.id)).toEqual([lost.id])
    expect((await html(`/media/${lost.id}`, cookie)).status).toBe(404)
    expect((await html(`/media/${kept.id}`, cookie)).status).toBe(200)
  })
})
