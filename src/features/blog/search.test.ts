import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { env } from 'cloudflare:workers'
import { ftsQuery } from './server'
import { admin, createPost, html, later, publish, publishedPost, wait } from './testing'
import { call } from '../../../tests/helpers'

const search = async (q: string) => (await html(`/cari?q=${encodeURIComponent(q)}`)).text()

describe('search (BLOG-09, BLOG-03)', () => {
  it('finds a visible post by a word of its body, never a draft or a scheduled post', async () => {
    const cookie = await admin()
    await publishedPost(cookie, 'Kopi pagi', { body: 'Hari ini saya menyeduh kopi gayo di Takengon.' })
    await createPost(cookie, 'Draf rahasia', { body: 'Catatan tentang Takengon yang belum siap.' })
    await publish(cookie, await createPost(cookie, 'Terjadwal', { body: 'Perjalanan ke Takengon minggu depan.' }), later(60_000))

    const page = await search('takengon')
    expect(page).toContain('Kopi pagi')
    expect(page).not.toContain('Draf rahasia')
    expect(page).not.toContain('Terjadwal')
    expect(page).toContain('1 artikel cocok')
  })

  it('shows a scheduled post once its time comes, without a write', async () => {
    const cookie = await admin()
    await publish(cookie, await createPost(cookie, 'Segera terbit', { body: 'Resep rendang padang.' }), later(1200))
    expect(await search('rendang')).not.toContain('Segera terbit')
    await wait(1300)
    expect(await search('rendang')).toContain('Segera terbit')
  })

  it('follows edits and deletes, matches prefixes and accents, and ignores FTS operators', async () => {
    const cookie = await admin()
    const post = await publishedPost(cookie, 'Café di Bandung', { body: 'Tempat ngopi yang tenang.' })
    expect(await search('cafe')).toContain('Café di Bandung')
    expect(await search('band')).toContain('Café di Bandung')
    expect(await search('"OR" NEAR(')).toContain('Tidak ada artikel yang cocok')
    const saved = await call(`/api/admin/posts/${post.id}`, { method: 'PUT', cookie, body: { title: 'Warung di Bogor', body: 'Tempat makan.', updated_at: post.updated_at } })
    expect(saved.status).toBe(200)
    expect(await search('bandung')).not.toContain('Warung di Bogor')
    expect(await search('bogor')).toContain('Warung di Bogor')
    await call(`/api/admin/posts/${post.id}`, { method: 'DELETE', cookie })
    expect(await search('bogor')).toContain('Tidak ada artikel yang cocok')
    expect(await database(env).blogPublicSearch('bogor', 1)).toMatchObject({ total: 0 })
  })

  it('quotes every word', () => {
    expect(ftsQuery('kopi OR teh*')).toBe('"kopi"* "OR"* "teh"*')
    expect(ftsQuery('  -- ')).toBeNull()
  })
})
