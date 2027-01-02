// "Terbitkan", "Pratinjau", and "Lihat di situs" (SPEC §7.2, CMS-16): one write saves and publishes, or changes
// nothing; a preview shows a draft to admins only; an entry knows its live address.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const article = (judul: string, isi = 'Isi.', slug = 'cerita') => ({ slug, parent: null, data: { judul, isi } })
const draft = async (judul: string, type = 'artikel') => json<Entry>(await api(`types/${type}/entries`, 'POST', article(judul)), 201)
const current = async (id: number) => json<Entry>(await api(`entries/${id}`))
const total = async (type: string) => (await json<{ total: number }>(await api(`types/${type}/entries`))).total
const publish = (entry: Entry, input?: object) => api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision, ...input })
const save = async (entry: Entry, input: object) => json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, ...input }))
const page = async (path: string) => { const response = await call(path); return { status: response.status, body: await response.text() } }
const publishedDate = (id: number, instant: string) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
  void state.storage.sql.exec('UPDATE cms_entries SET first_published_at = ? WHERE id = ?', instant, id))

describe('Terbitkan', () => {
  it('saves and publishes unsaved edits in one step, and keeps the publication date', async () => {
    const first = await json<Entry>(await publish(await draft('Judul lama'), article('Judul baru')))
    expect(first).toMatchObject({ status: 'published', revision: 2, publishedRevision: 2, published: { data: { judul: 'Judul baru' } } })
    expect(first.history).toHaveLength(2)
    expect((await page('/posts/cerita')).body).toContain('Judul baru')

    await publishedDate(first.id, '2026-03-01T00:00:00.000Z')
    const again = await json<Entry>(await publish(first, article('Judul ketiga')))
    expect(again).toMatchObject({ status: 'published', revision: 3, publishedAt: '2026-03-01T00:00:00.000Z' })
    expect((await page('/posts/cerita')).body).toContain('Judul ketiga')
  })

  it('adds no revision when nothing was edited', async () => {
    const entry = await draft('Satu')
    const live = await json<Entry>(await publish(entry, article('Satu')))
    expect(live).toMatchObject({ status: 'published', revision: 1 })
    expect(await json<Entry>(await publish(live, article('Satu')))).toMatchObject({ status: 'published', revision: 1, history: [{ revision: 1 }] })
  })

  it('saves and publishes nothing when a field is invalid', async () => {
    const live = await json<Entry>(await publish(await draft('Tetap'), article('Tetap')))
    const response = await publish(live, article('', 'Lain'))
    expect(response.status).toBe(400)
    expect((await response.json<{ fields: Record<string, string> }>()).fields.judul).toBeTruthy()
    expect(await current(live.id)).toEqual(live)
    expect((await page('/posts/cerita')).body).toContain('Tetap')
  })

  it('saves nothing when only the publish check fails', async () => {
    const add = async (slug: string, parent: number | null) => json<Entry>(await api('types/halaman/entries', 'POST', { slug, parent, data: { judul: slug, isi: 'x' } }), 201)
    const a = await json<Entry>(await publish(await add('a', null)))
    const b = await json<Entry>(await publish(await add('b', a.id)))
    // B moves out from under A in its draft only, so a draft may put A under B while the live tree may not.
    await save(b, { slug: 'b', parent: null, data: { judul: 'b', isi: 'x' } })
    const response = await publish(a, { slug: 'a', parent: b.id, data: { judul: 'a', isi: 'x' } })
    expect(response.status).toBe(400)
    expect((await response.json<{ fields: Record<string, string> }>()).fields.parent).toContain('lingkaran')
    expect(await current(a.id)).toEqual(a)
  })

  it('creates and publishes a new entry in one step, or creates none', async () => {
    const refused = await api('types/artikel/entries', 'POST', { ...article(''), publish: true })
    expect(refused.status).toBe(400)
    expect(await total('artikel')).toBe(0)
    const live = await json<Entry>(await api('types/artikel/entries', 'POST', { ...article('Baru'), publish: true }), 201)
    expect(live).toMatchObject({ status: 'published', revision: 1, publishedRevision: 1 })
    expect((await page('/posts/cerita')).status).toBe(200)
  })

  it('catches every newer version: saving over one names the version that was seen', async () => {
    const opened = await draft('Awal')
    const theirs = await save(opened, article('Versi mereka'))
    const refused = await publish(opened, article('Versi saya'))
    expect(refused.status).toBe(409)
    const seen = (await refused.json<{ current: Entry }>()).current
    expect(seen.revision).toBe(theirs.revision)

    await save(theirs, article('Versi ketiga'))
    expect((await publish(seen, article('Versi saya'))).status).toBe(409)
    const mine = await json<Entry>(await publish(await current(opened.id), article('Versi saya')))
    expect(mine.published!.data.judul).toBe('Versi saya')
    expect(mine.history).toHaveLength(4)
  })
})

describe('Pratinjau', () => {
  it('shows the draft to admins only, never cached or indexed, and never to a visitor', async () => {
    const live = await json<Entry>(await publish(await draft('Sudah terbit'), article('Sudah terbit')))
    const edited = await save(live, article('Belum terbit', 'Rahasia draf.'))
    const response = await api(`entries/${edited.id}/preview`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
    const html = await response.text()
    expect(html).toContain('Belum terbit')
    expect(html).toContain('Rahasia draf.')
    expect(html).toContain('Pratinjau draf.')

    expect((await call(`/api/admin/entries/${edited.id}/preview`)).status).toBe(401)
    expect((await call(`/api/admin/entries/${edited.id}/preview`, { cookie: await accountSession(admin) })).status).toBe(403)
    expect((await page('/posts/cerita')).body).not.toContain('Belum terbit')

    const never = await json<Entry>(await api('types/artikel/entries', 'POST', article('Hanya draf', 'x', 'draf-saja')), 201)
    expect((await api(`entries/${never.id}/preview`)).status).toBe(200)
    expect((await page('/posts/draf-saja')).status).toBe(404)
    expect((await api('entries/999/preview')).status).toBe(404)
  })

  it('shows what visitors would see around the draft: only published subpages', async () => {
    const add = async (slug: string, parent: number | null) => json<Entry>(await api('types/halaman/entries', 'POST', { slug, parent, data: { judul: `Halaman ${slug}`, isi: 'x' } }), 201)
    const top = await add('induk', null)
    await publish(await add('terbit', top.id))
    await add('rahasia', top.id)
    const html = await (await api(`entries/${top.id}/preview`)).text()
    expect(html).toContain('Halaman terbit')
    expect(html).not.toContain('Halaman rahasia')
  })

  it('explains a type without a page', async () => {
    const binding = (await json<{ id: number; pattern: string }[]>(await api('bindings'))).find(b => b.pattern === '/kategori/:slug')!
    expect((await api(`bindings/${binding.id}`, 'DELETE')).status).toBeLessThan(300)
    const category = await json<Entry>(await api('types/kategori/entries', 'POST', { slug: 'seduh', parent: null, data: { nama: 'Seduh' } }), 201)
    expect(await json<{ error: string }>(await api(`entries/${category.id}/preview`), 404)).toEqual({ error: 'Jenis konten ini belum punya halaman di situs.' })
  })
})

describe('Lihat di situs', () => {
  const address = async (id: number) => (await json<{ url: string | null }>(await api(`entries/${id}/address`))).url

  it('gives the live address of a published entry, and none otherwise', async () => {
    const entry = await draft('Satu')
    expect(await address(entry.id)).toBeNull()
    await publish(entry)
    expect(await address(entry.id)).toBe('/posts/cerita')

    const add = async (slug: string, parent: number | null) => json<Entry>(await api('types/halaman/entries', 'POST', { slug, parent, data: { judul: slug, isi: 'x' } }), 201)
    const top = await json<Entry>(await publish(await add('tentang', null)))
    const child = await json<Entry>(await publish(await add('tim', top.id)))
    expect(await address(child.id)).toBe('/tentang/tim')

    const category = await json<Entry>(await api('types/kategori/entries', 'POST', { slug: 'seduh', parent: null, data: { nama: 'Seduh' } }), 201)
    await publish(category)
    expect(await address(category.id)).toBe('/kategori/seduh')
    expect((await api('entries/999/address')).status).toBe(404)
  })
})
