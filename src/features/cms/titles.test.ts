// Page titles (SPEC §7.1, CMS-13): the server-rendered HTML of each public page names itself, before the site's name.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Entry } from '@/features/cms/entries/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  await json(await api('settings/site', 'PUT', { changes: { 'site.title': 'Toko Kopi' } }))
})

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const create = async (type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent, data }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const titleOf = (html: string) => html.match(/<title>([\s\S]*?)<\/title>/)?.[1]
const title = async (path: string, cookie?: string) => titleOf(await (await call(path, { cookie })).text())

describe('page titles', () => {
  it('names an entry, a nested page, and a list, and leaves the home page with the site name', async () => {
    await publish(await create('artikel', 'cerita', { judul: 'Cerita Kopi', isi: 'Isi' }))
    const about = await publish(await create('halaman', 'tentang', { judul: 'Tentang Kami', isi: 'Isi' }))
    await publish(await create('halaman', 'tim', { judul: 'Tim Kami', isi: 'Isi' }, about.id))
    await json(await api('bindings', 'POST', { pattern: '/arsip', template: 'artikel-daftar' }), 201)

    expect(await title('/')).toBe('Toko Kopi')
    expect(await title('/posts/cerita')).toBe('Cerita Kopi · Toko Kopi')
    expect(await title('/tentang')).toBe('Tentang Kami · Toko Kopi')
    expect(await title('/tentang/tim')).toBe('Tim Kami · Toko Kopi')
    expect(await title('/arsip')).toBe('Artikel · Toko Kopi')
    // A signed-in visitor is not served from the cache: the same titles.
    expect(await title('/', admin)).toBe('Toko Kopi')
    expect(await title('/posts/cerita', admin)).toBe('Cerita Kopi · Toko Kopi')
  })

  it('keeps the title in a cached page, gives a missing page none, and escapes it', async () => {
    const entry = await publish(await create('artikel', 'tanda', { judul: '</title><script>alert(1)</script> & "Kopi"', isi: 'Isi' }))
    const escaped = '&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Kopi&quot; · Toko Kopi'
    const first = await (await call('/posts/tanda')).text()
    expect(titleOf(first)).toBe(escaped)
    expect(first).not.toContain('<script>alert')

    // Changed behind the API's back: the second response comes from the cache.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      state.storage.sql.exec("UPDATE cms_entry_revisions SET data = json_set(data, '$.judul', 'Lain') WHERE entry_id = ?", entry.id))
    expect(await title('/posts/tanda')).toBe(escaped)

    const missing = await call('/posts/belum-ada')
    expect(missing.status).toBe(404)
    expect(titleOf(await missing.text())).toBe('Toko Kopi')
  })

  it('gives a template preview the title of its page', async () => {
    const draft = await create('artikel', 'draf', { judul: 'Masih Draf', isi: 'Isi' })
    expect(await title(`/api/admin/templates/artikel-detail/preview?entry=${draft.id}`, admin)).toBe('Masih Draf · Toko Kopi')
    expect(await title('/api/admin/templates/artikel-daftar/preview', admin)).toBe('Artikel · Toko Kopi')
  })
})
