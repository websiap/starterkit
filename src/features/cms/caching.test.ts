// Public reads (SPEC §7.1, CMS-11): anonymous bound pages are cached for at most 60 seconds, in the browser and in the
// Worker isolate; images answer 304; and uncached reads stay within the row targets with 1,000 published articles.
import { abortAllDurableObjects, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { PAGE_CACHE, cachedPage, clearPageCache, pageGeneration, storePage } from '@/features/cms/pages/cache'
import { invalidatePublicSettings } from '@/features/settings/read'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const create = async (type: string, slug: string, data: Record<string, unknown>) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const article = async (slug: string, judul: string) => publish(await create('artikel', slug, { judul, isi: 'Isi' }))
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
/** Changes a title behind the API's back, so a cached page shows that it was not read again. */
const retitle = (id: number, judul: string) => inDb(sql => sql.exec("UPDATE cms_entry_revisions SET data = json_set(data, '$.judul', ?) WHERE entry_id = ?", judul, id))

describe('cached pages', () => {
  it('serves anonymous visitors from memory for 60 seconds at most, and signed-in ones fresh', async () => {
    const entry = await article('cerita', 'Judul Pertama')
    const first = await call('/posts/cerita')
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(first.headers.get('Vary')).toBe('Cookie')
    expect(first.headers.get('Content-Type')).toContain('text/html')
    expect(await first.text()).toContain('Judul Pertama')

    await retitle(entry.id, 'Judul Kedua')
    const again = await call('/posts/cerita')
    expect(await again.text()).toContain('Judul Pertama')
    expect(again.headers.get('Cache-Control')).toMatch(/^public, max-age=([1-5]?\d|60)$/)

    const signedIn = await call('/posts/cerita', { cookie: admin })
    expect(signedIn.headers.get('Cache-Control')).toBeNull()
    expect(await signedIn.text()).toContain('Judul Kedua')
    expect((await call('/posts/cerita', { method: 'HEAD' })).status).toBe(200)
  })

  it('drops the pages on a CMS write in the same isolate', async () => {
    const entry = await article('cerita', 'Judul Pertama')
    expect(await (await call('/')).text()).toContain('Judul Pertama')
    expect(await (await call('/posts/cerita')).text()).toContain('Judul Pertama')

    const draft = await json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: 'cerita', parent: null, data: { judul: 'Judul Baru', isi: 'Isi' } }))
    await publish(draft)
    for (const path of ['/', '/posts/cerita']) expect(await (await call(path)).text(), path).toContain('Judul Baru')

    await json(await api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: draft.revision }))
    expect((await call('/posts/cerita')).status).toBe(404)
  })

  it('caches no missing page and no preview, and follows the site settings', async () => {
    const missing = await call('/posts/belum-ada')
    expect(missing.status).toBe(404)
    expect(missing.headers.get('Cache-Control') ?? '').not.toContain('public')
    const draft = await create('artikel', 'belum-ada', { judul: 'Akhirnya Ada', isi: 'Isi' })
    const preview = await api(`templates/artikel-detail/preview?entry=${draft.id}`)
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
    await publish(draft)
    expect((await call('/posts/belum-ada')).status).toBe(200)

    await json(await api('settings/site', 'PUT', { changes: { 'site.title': 'Toko Baru' } }))
    expect(await (await call('/posts/belum-ada')).text()).toContain('<title>Akhirnya Ada · Toko Baru</title>')
  })

  it('does not keep a page across a new database', async () => {
    await article('cerita', 'Situs Lama')
    expect(await (await call('/posts/cerita')).text()).toContain('Situs Lama')
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.deleteAll())
    await abortAllDurableObjects()
    expect((await call('/posts/cerita')).status).toBe(404)
  })

  it('stays bounded, expires, and refuses a page rendered before a clear', () => {
    clearPageCache()
    for (let i = 0; i < PAGE_CACHE.pages + 5; i++) storePage(`/p${i}`, 'x', '{}', pageGeneration(), 1000)
    expect(cachedPage('/p0', '{}', 1000)).toBeNull()
    expect(cachedPage(`/p${PAGE_CACHE.pages + 4}`, '{}', 1000)).toMatchObject({ html: 'x', maxAge: 60 })
    expect(Array.from({ length: PAGE_CACHE.pages + 5 }, (_, i) => cachedPage(`/p${i}`, '{}', 1000)).filter(Boolean)).toHaveLength(PAGE_CACHE.pages)

    storePage('/besar', 'x'.repeat(PAGE_CACHE.length + 1), '{}', pageGeneration(), 1000)
    expect(cachedPage('/besar', '{}', 1000)).toBeNull()

    storePage('/lama', 'x', '{}', pageGeneration(), 1000)
    expect(cachedPage('/lama', '{}', 31_000)).toMatchObject({ maxAge: 30 })
    expect(cachedPage('/lama', '{"a":1}', 31_000)).toBeNull()
    expect(cachedPage('/lama', '{}', 60_500)).toBeNull()
    expect(cachedPage('/lama', '{}', 61_000)).toBeNull()

    const before = pageGeneration()
    clearPageCache()
    storePage('/basi', 'x', '{}', before, 1000)
    expect(cachedPage('/basi', '{}', 1000)).toBeNull()
  })

  it('clears the pages after every CMS admin write route', () => {
    const modules = import.meta.glob<Record<string, { changesPages?: boolean }>>('/src/features/cms/routes/api/**/*.ts', { eager: true })
    const unmarked = Object.entries(modules).flatMap(([file, module]) => /\/(dry-run|site\/preview|type-editor\/(preview|page))\.ts$/.test(file) ? []
      : ['POST', 'PUT', 'PATCH', 'DELETE'].filter(method => module[method] && !module[method]!.changesPages).map(method => `${method} ${file}`))
    expect(Object.keys(modules).length).toBeGreaterThan(10)
    expect(unmarked).toEqual([])
  })
})

describe('images', () => {
  it('answers 304 to a matching If-None-Match, only while the image is public', async () => {
    const photo = (await json<MediaItem>(await uploadFile(admin, PNG), 201)).id
    const entry = await publish(await create('artikel', 'foto', { judul: 'Foto', isi: 'Isi', sampul: photo }))
    const full = await call(`/media/${photo}`)
    const etag = full.headers.get('ETag')!
    expect(etag).toBeTruthy()
    await full.arrayBuffer()

    for (const header of [etag, `W/${etag}`, `"lain", ${etag}`]) {
      const cached = await call(`/media/${photo}`, { headers: { 'If-None-Match': header } })
      expect(cached.status, header).toBe(304)
      expect(cached.headers.get('ETag')).toBe(etag)
      expect(cached.headers.get('Cache-Control')).toBe('public, max-age=300')
      expect(await cached.text()).toBe('')
    }
    const other = await call(`/media/${photo}`, { headers: { 'If-None-Match': '"lain"' } })
    expect(other.status).toBe(200)
    await other.arrayBuffer()

    await json(await api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: entry.revision }))
    expect((await call(`/media/${photo}`, { headers: { 'If-None-Match': etag } })).status).toBe(404)
  })
})

describe('row targets with 1,000 published articles', () => {
  /** 5 categories, and 1,000 published articles that each have their own cover image, seeded as the app stores them. */
  const seed = () => inDb((sql) => {
    const series = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)'
    const at = "strftime('%Y-%m-%dT%H:%M:%fZ', 1700000000 + i, 'unixepoch')"
    const entries = (type: string, count: number, base: number, data: string) => {
      sql.exec(`INSERT INTO cms_entries (id, type_id, revision, slug, published_revision, published_slug, published_at, first_published_at, created_at, updated_at)
        ${series} SELECT ${base} + i, '${type}', 1, '${type}-' || i, 1, '${type}-' || i, ${at}, ${at}, ${at}, ${at} FROM n`, count)
      sql.exec(`INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at)
        ${series} SELECT ${base} + i, 1, 1, '${type}-' || i, ${data}, 'save', ${at} FROM n`, count)
    }
    sql.exec(`INSERT INTO cms_media (object_key, file_name, content_type, size, created_at)
      ${series} SELECT 'media/' || i, 'foto-' || i || '.png', 'image/png', 16, ${at} FROM n`, 1000)
    entries('kategori', 5, 100, "json_object('nama', 'Kategori ' || i)")
    entries('artikel', 1000, 1000, "json_object('judul', 'Artikel ' || i, 'ringkasan', 'Ringkas', 'isi', 'Isi', 'kategori', 101 + i % 5, 'sampul', i)")
    for (const side of ['draft', 'published']) {
      sql.exec(`INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public)
        ${series} SELECT 1000 + i, '${side}', 'sampul', 'media', i, 1 FROM n`, 1000)
      sql.exec(`INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public)
        ${series} SELECT 1000 + i, '${side}', 'kategori', 'entry', 101 + i % 5, 1 FROM n`, 1000)
    }
  })

  /** The rows SQLite read for one request, with nothing cached in the Durable Object or the isolate. */
  async function rowsRead(request: () => Promise<Response>): Promise<number> {
    const cursors: { rowsRead: number }[] = []
    let restore = () => {}
    await inDb((sql) => {
      invalidatePublicSettings(sql)
      const exec = sql.exec
      sql.exec = ((query: string, ...params: unknown[]) => {
        const cursor = exec.call(sql, query, ...params)
        cursors.push(cursor)
        return cursor
      }) as typeof sql.exec
      restore = () => { sql.exec = exec }
    })
    clearPageCache()
    const response = await request()
    expect(response.status).toBe(200)
    await response.arrayBuffer()
    return inDb(() => {
      restore()
      return cursors.reduce((total, cursor) => total + cursor.rowsRead, 0)
    })
  }

  it('reads at most 200 rows for the home page, 10 for an image, and 200 for a library page', async () => {
    await seed()
    await env.MEDIA.put('media/500', PNG)

    const home = await rowsRead(() => call('/'))
    const image = await rowsRead(() => call('/media/500'))
    const library = await rowsRead(() => api('media?size=20'))
    expect(home).toBeGreaterThan(20)
    expect(home).toBeLessThanOrEqual(200)
    expect(image).toBeGreaterThan(0)
    expect(image).toBeLessThanOrEqual(10)
    expect(library).toBeGreaterThan(20)
    expect(library).toBeLessThanOrEqual(200)

    const page = await json<{ total: number; items: MediaItem[] }>(await api('media?size=20'))
    expect(page.total).toBe(1000)
    expect(page.items).toHaveLength(20)
    expect(page.items[0]).toMatchObject({ id: 1000, fileName: 'foto-1000.png', uses: 1 })
    expect(await (await call('/')).text()).toContain('Artikel 1000')
  })
})
