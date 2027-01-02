// SEO, sitemap, robots, and feed (docs/cms/SPEC.md §7.3): what search engines and link previews get, from published
// content only.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry, Seo } from '@/features/cms/entries/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import { invalidatePublicSettings } from '@/features/settings/read'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

const ORIGIN = 'http://example.com'
let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const create = async (type: string, slug: string, data: Record<string, unknown>, seo?: Seo, parent: number | null = null) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent, data, seo }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const save = async (entry: Entry, changes: { seo?: Seo; data?: Record<string, unknown> }) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: entry.draft.slug, parent: entry.draft.parent, data: entry.draft.data, ...changes }))
const article = async (slug: string, data: Record<string, unknown> = {}, seo?: Seo) =>
  publish(await create('artikel', slug, { judul: `Judul ${slug}`, isi: `Isi ${slug}.`, ...data }, seo))
const image = async () => (await json<{ id: number }>(await uploadFile(admin, PNG), 201)).id
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

const visit = async (path: string, status = 200) => {
  const response = await call(path)
  expect(response.status, path).toBe(status)
  return response.text()
}
const meta = (html: string, name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1]
const canonical = (html: string) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1]
const locations = (xml: string) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => match[1]!.replace(ORIGIN, ''))

describe('the head of a page', () => {
  it('falls back to the first public text and image, with a canonical address and share tags', async () => {
    const sampul = await image()
    await article('kopi', { ringkasan: 'Biji kopi dari lereng.', sampul })
    const html = await visit('/posts/kopi')
    expect(meta(html, 'description')).toBe('Biji kopi dari lereng.')
    expect(canonical(html)).toBe(`${ORIGIN}/posts/kopi`)
    expect(meta(html, 'og:title')).toBe('Judul kopi · Ruang')
    expect(meta(html, 'og:site_name')).toBe('Ruang')
    expect(meta(html, 'og:url')).toBe(`${ORIGIN}/posts/kopi`)
    expect(meta(html, 'og:type')).toBe('article')
    expect(meta(html, 'og:image')).toBe(`${ORIGIN}/media/${sampul}`)
    expect(meta(html, 'twitter:card')).toBe('summary_large_image')
    expect(meta(html, 'robots')).toBeUndefined()
    expect(html).toContain(`<link rel="alternate" type="application/rss+xml" title="Ruang" href="${ORIGIN}/feed.xml"`)
  })

  it('takes the text out of the formatting, and cuts it at a word', async () => {
    await article('panjang', { isi: `## Judul bagian\n\nKopi **enak** & [murah](/x) "sekali". ${'kata '.repeat(60)}` })
    const description = meta(await visit('/posts/panjang'), 'description')!
    expect(description.startsWith('Judul bagian Kopi enak &amp; murah &quot;sekali&quot;. kata kata')).toBe(true)
    expect(description.endsWith('kata…')).toBe(true)
    expect(description.length).toBeLessThanOrEqual(200)
  })

  it('uses what the owner wrote, and only once it is published', async () => {
    const other = await image()
    const post = await article('kopi', {}, { description: 'Pertama', image: other })
    const draft = await save(post, { seo: { description: 'Calon', hidden: true } })
    let html = await visit('/posts/kopi')
    expect(meta(html, 'description')).toBe('Pertama')
    expect(meta(html, 'og:image')).toBe(`${ORIGIN}/media/${other}`)
    expect(meta(html, 'robots')).toBeUndefined()
    // The share image is public once it is published, and no longer when the entry stops using it.
    expect((await call(`/media/${other}`)).status).toBe(200)

    await publish(draft)
    html = await visit('/posts/kopi')
    expect(meta(html, 'description')).toBe('Calon')
    expect(meta(html, 'robots')).toBe('noindex')
    expect(meta(html, 'og:image')).toBeUndefined()
    expect((await call(`/media/${other}`)).status).toBe(404)
  })

  it('keeps the search settings through a save that does not send them, a restore, and a deleted image', async () => {
    const photo = await image()
    const post = await article('kopi', {}, { description: 'Tetap', image: photo, hidden: true })
    const saved = await save(post, { data: { ...post.draft.data, isi: 'Baru' } })
    expect(saved.draft.seo).toEqual({ description: 'Tetap', image: photo, hidden: true })
    const emptied = await save(saved, { seo: {} })
    expect(emptied.draft.seo).toBeNull()
    const restored = await json<Entry>(await api(`entries/${post.id}/restore`, 'POST', { expectedRevision: emptied.revision, revision: 1 }))
    expect(restored.draft.seo).toEqual({ description: 'Tetap', image: photo, hidden: true })
    // A share image counts as a use: it cannot be deleted from under the page.
    const blocked = await json<{ error: string }>(await api(`media/${photo}`, 'DELETE'), 409)
    expect(blocked.error).toContain('Judul kopi')
    expect(blocked.error).toContain('Gambar saat dibagikan')
  })

  it('refuses what it cannot show', async () => {
    const post = await create('artikel', 'kopi', { judul: 'Kopi', isi: 'Isi' })
    for (const seo of [{ description: 'x'.repeat(161) }, { image: 999 }]) {
      const body = await json<{ fields: Record<string, string> }>(await api(`entries/${post.id}`, 'PUT', {
        expectedRevision: post.revision, slug: 'kopi', parent: null, data: post.draft.data, seo,
      }), 400)
      expect(body.fields).toHaveProperty('seo')
    }
    expect((await api(`entries/${post.id}`, 'PUT', { expectedRevision: post.revision, slug: 'kopi', parent: null, data: post.draft.data, seo: { image: 'x' } })).status).toBe(400)
  })

  it('names one address for a page that answers at two', async () => {
    await article('kopi')
    const about = await publish(await create('halaman', 'tentang', { judul: 'Tentang', isi: 'Isi' }))
    expect(canonical(await visit('/'))).toBe(`${ORIGIN}/`)
    await json(await api('site/home', 'PUT', { home: { kind: 'page', id: about.id } }))
    expect(canonical(await visit('/tentang'))).toBe(`${ORIGIN}/`)
    expect(canonical(await visit('/'))).toBe(`${ORIGIN}/`)
    expect(canonical(await visit('/posts'))).toBe(`${ORIGIN}/posts`)
    await json(await api('site/home', 'PUT', { home: { kind: 'list', type: 'artikel' } }))
    expect(canonical(await visit('/posts'))).toBe(`${ORIGIN}/`)
  })

  it('has nothing for a page that does not exist', async () => {
    const html = await visit('/tidak-ada', 404)
    expect(canonical(html)).toBeUndefined()
    expect(meta(html, 'og:url')).toBeUndefined()
  })
})

describe('sitemap, robots, and feed', () => {
  it('list published content that search engines may see, and nothing else', async () => {
    await article('terbit')
    await article('sembunyi', {}, { hidden: true })
    await create('artikel', 'draf', { judul: 'Judul draf', isi: 'Isi' })
    const parent = await publish(await create('halaman', 'tentang', { judul: 'Tentang', isi: 'Isi' }))
    await publish(await create('halaman', 'tim', { judul: 'Tim', isi: 'Isi' }, undefined, parent.id))
    await create('halaman', 'rahasia', { judul: 'Rahasia', isi: 'Isi' })
    await publish(await create('kategori', 'kopi', { nama: 'Kopi' }))

    const sitemap = await call('/sitemap.xml')
    expect(sitemap.status).toBe(200)
    expect(sitemap.headers.get('content-type')).toContain('application/xml')
    expect(sitemap.headers.get('cache-control')).toBe('public, max-age=60')
    expect(locations(await sitemap.text()).sort()).toEqual(['/', '/kategori/kopi', '/posts/terbit', '/tentang', '/tentang/tim'])

    const feed = await call('/feed.xml')
    expect(feed.headers.get('content-type')).toContain('application/rss+xml')
    const xml = await feed.text()
    expect(xml).toContain(`<link>${ORIGIN}/posts/terbit</link>`)
    expect(xml).toContain('<title>Judul terbit</title>')
    expect(xml).toContain('<description>Isi terbit.</description>')
    expect(xml).not.toContain('sembunyi')
    expect(xml).not.toContain('draf')
    expect(xml).not.toContain('Tentang')

    const robots = await visit('/robots.txt')
    expect(robots).toContain('Disallow: /admin')
    expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
  })

  it('follow publishing and unpublishing at once, and the home page choice', async () => {
    const post = await article('kopi')
    const about = await publish(await create('halaman', 'tentang', { judul: 'Tentang', isi: 'Isi' }))
    expect(locations(await visit('/sitemap.xml'))).toContain('/posts/kopi')
    await json(await api(`entries/${post.id}/unpublish`, 'POST', { expectedRevision: post.revision }))
    expect(locations(await visit('/sitemap.xml'))).not.toContain('/posts/kopi')
    expect(await visit('/feed.xml')).not.toContain('kopi')
    await json(await api('site/home', 'PUT', { home: { kind: 'page', id: about.id } }))
    expect(locations(await visit('/sitemap.xml')).sort()).toEqual(['/', '/posts'])
  })

  it('escape what goes into XML', async () => {
    await article('tanda', { judul: '<Kopi> & "teh"' })
    expect(await visit('/feed.xml')).toContain('<title>&lt;Kopi&gt; &amp; &quot;teh&quot;</title>')
  })

  it('give the feed the newest 20 articles', async () => {
    for (let index = 1; index <= 22; index++) await article(`a${index}`)
    const xml = await visit('/feed.xml')
    expect(xml.match(/<item>/g)).toHaveLength(20)
    expect(xml).toContain('/posts/a22</link>')
    expect(xml).not.toContain('/posts/a1</link>')
  })

  it('read a site of 1,000 articles once, then nothing until a write', async () => {
    await article('asli')
    // 999 more published articles, written straight into the tables the way publishing writes them.
    await inDb((sql) => {
      sql.exec(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
        INSERT INTO cms_entries (id, type_id, revision, slug, published_revision, published_slug, published_at, first_published_at, created_at, updated_at)
        SELECT i + 100, 'artikel', 1, 'b' || i, 1, 'b' || i, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '2026-01-01', '2026-01-01' FROM n`)
      sql.exec(`INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at)
        SELECT id, 1, 1, slug, json_object('judul', slug, 'isi', 'Isi'), 'save', created_at FROM cms_entries WHERE id > 100`)
    })
    const rowsRead = async (path: string) => {
      const cursors: { rowsRead: number }[] = []
      let restore = () => {}
      await inDb((sql) => {
        const exec = sql.exec
        sql.exec = ((query: string, ...params: unknown[]) => { const cursor = exec.call(sql, query, ...params); cursors.push(cursor); return cursor }) as typeof sql.exec
        restore = () => { sql.exec = exec }
      })
      clearPageCache()
      const body = await visit(path)
      return { body, rows: await inDb(() => { restore(); return cursors.reduce((total, cursor) => total + cursor.rowsRead, 0) }) }
    }
    await inDb(sql => invalidatePublicSettings(sql))
    const first = await rowsRead('/sitemap.xml')
    expect(locations(first.body)).toHaveLength(1001)
    expect(first.rows).toBeLessThanOrEqual(3100)
    expect((await rowsRead('/sitemap.xml')).rows).toBe(0)
    await rowsRead('/feed.xml')
    expect((await rowsRead('/feed.xml')).rows).toBe(0)
    await inDb(sql => invalidatePublicSettings(sql))
    expect((await rowsRead('/feed.xml')).rows).toBeLessThanOrEqual(100)
    // Kept in the isolate too: a second reader does not reach the Durable Object.
    await visit('/sitemap.xml')
    await inDb(sql => sql.exec("UPDATE cms_entries SET published_slug = 'diubah' WHERE id = 102"))
    await inDb(sql => invalidatePublicSettings(sql))
    expect(await visit('/sitemap.xml')).not.toContain('diubah')
  })
})

describe('upgrading from 0.4.0', () => {
  it('keeps every page, with no search settings saved', async () => {
    await article('kopi')
    await inDb((sql) => {
      sql.exec('ALTER TABLE cms_entry_revisions DROP COLUMN seo')
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0017_seo'")
      invalidatePublicSettings(sql)
    })
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => applyMigrations(state.storage))
    clearPageCache()
    const html = await visit('/posts/kopi')
    expect(html).toContain('Isi kopi.')
    expect(meta(html, 'description')).toBe('Isi kopi.')
    const id = await inDb(sql => sql.exec<{ id: number }>('SELECT id FROM cms_entries').one().id)
    expect((await json<Entry>(await api(`entries/${id}`))).draft.seo).toBeNull()
  })
})
