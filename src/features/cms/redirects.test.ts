// Changed addresses (docs/cms/SPEC.md §7.3): the old one redirects (301) to where the page is now, until another entry
// uses it.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
import { invalidatePublicSettings } from '@/features/settings/read'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const create = async (type: string, slug: string, parent: number | null = null) => json<Entry>(await api(`types/${type}/entries`, 'POST',
  { slug, parent, data: type === 'kategori' ? { nama: slug } : { judul: `Judul ${slug}`, isi: 'Isi.' } }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const page = async (type: string, slug: string, parent: number | null = null) => publish(await create(type, slug, parent))
const save = async (entry: Entry, slug: string, parent = entry.draft.parent) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug, parent, data: entry.draft.data }))
const rename = async (entry: Entry, slug: string, parent = entry.draft.parent) => publish(await save(entry, slug, parent))
const unpublish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: entry.revision }))
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

/** What a visitor gets: the status, and where a redirect leads. */
async function visit(path: string) {
  const response = await call(path)
  return response.status === 301 ? `301 ${response.headers.get('location')}` : String(response.status)
}

describe('a changed address', () => {
  it('redirects the old address to the new one, once published', async () => {
    const post = await page('artikel', 'lama')
    expect(await visit('/posts/lama')).toBe('200')
    const draft = await save(post, 'baru')
    expect(await visit('/posts/lama')).toBe('200')
    expect(await visit('/posts/baru')).toBe('404')
    await publish(draft)
    const response = await call('/posts/lama')
    expect([response.status, response.headers.get('location'), response.headers.get('cache-control')]).toEqual([301, '/posts/baru', 'public, max-age=60'])
    expect(await visit('/posts/lama/')).toBe('301 /posts/baru')
    expect(await visit('/posts/baru')).toBe('200')
    const signedIn = await call('/posts/lama', { cookie: admin })
    expect([signedIn.status, signedIn.headers.get('cache-control')]).toEqual([301, 'no-store'])
  })

  it('never chains or loops, however often it changes', async () => {
    const a = await page('artikel', 'a')
    const b = await rename(a, 'b')
    const c = await rename(b, 'c')
    expect(await visit('/posts/a')).toBe('301 /posts/c')
    expect(await visit('/posts/b')).toBe('301 /posts/c')
    await rename(c, 'a')
    expect(await visit('/posts/a')).toBe('200')
    expect(await visit('/posts/b')).toBe('301 /posts/a')
    expect(await visit('/posts/c')).toBe('301 /posts/a')
  })

  it('gives way to the entry that takes the old address', async () => {
    await rename(await page('artikel', 'kopi'), 'kopi-lama')
    const newer = await page('artikel', 'kopi')
    expect(await visit('/posts/kopi')).toBe('200')
    // From then on the address is the newer entry's.
    await rename(newer, 'kopi-baru')
    expect(await visit('/posts/kopi')).toBe('301 /posts/kopi-baru')
  })

  it('redirects the pages below a renamed or moved page too', async () => {
    const top = await page('halaman', 'tentang')
    const child = await page('halaman', 'tim', top.id)
    await page('halaman', 'ani', child.id)
    const other = await page('halaman', 'profil')
    const renamed = await rename(top, 'kami')
    expect(await visit('/tentang')).toBe('301 /kami')
    expect(await visit('/tentang/tim')).toBe('301 /kami/tim')
    expect(await visit('/tentang/tim/ani')).toBe('301 /kami/tim/ani')
    await rename(child, 'tim', other.id)
    expect(await visit('/tentang/tim/ani')).toBe('301 /profil/tim/ani')
    expect(await visit('/kami/tim')).toBe('301 /profil/tim')
    expect(await visit('/kami')).toBe('200')
    expect(renamed.published!.slug).toBe('kami')
  })

  it('has nothing to offer while the page is not published, and remembers it after', async () => {
    const top = await page('halaman', 'tentang')
    await page('halaman', 'tim', top.id)
    const hidden = await unpublish(top)
    expect(await visit('/tentang')).toBe('404')
    expect(await visit('/tentang/tim')).toBe('404')
    await rename(hidden, 'kami')
    expect(await visit('/tentang')).toBe('301 /kami')
    expect(await visit('/tentang/tim')).toBe('301 /kami/tim')
    const again = await rename(await unpublish(await json<Entry>(await api(`entries/${top.id}`))), 'kami')
    expect(await visit('/kami')).toBe('200')
    expect(again.published!.slug).toBe('kami')
  })

  it('forgets a deleted entry', async () => {
    const renamed = await rename(await page('artikel', 'lama'), 'baru')
    expect((await api(`entries/${renamed.id}?expectedRevision=${renamed.revision}`, 'DELETE')).status).toBe(200)
    expect(await visit('/posts/lama')).toBe('404')
    expect(await inDb(sql => sql.exec('SELECT * FROM cms_redirects').toArray())).toEqual([])
  })

  it('keeps the page number of a list, and works when saved and published at once', async () => {
    const kopi = await page('kategori', 'kopi')
    await json(await api(`entries/${kopi.id}/publish`, 'POST', { expectedRevision: kopi.revision, slug: 'seduh', parent: null, data: kopi.draft.data }))
    expect(await visit('/kategori/kopi')).toBe('301 /kategori/seduh')
    expect(await visit('/kategori/kopi?halaman=2')).toBe('301 /kategori/seduh?halaman=2')
  })
})

describe('upgrading from 0.4.0', () => {
  it('adds the redirect table and changes nothing until an address changes', async () => {
    const post = await page('artikel', 'lama')
    await inDb((sql) => {
      sql.exec('DROP TABLE cms_redirects')
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0019_redirects'")
      invalidatePublicSettings(sql)
    })
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => applyMigrations(state.storage))
    clearPageCache()
    expect(await visit('/posts/lama')).toBe('200')
    await rename(post, 'baru')
    expect(await visit('/posts/lama')).toBe('301 /posts/baru')
  })
})
