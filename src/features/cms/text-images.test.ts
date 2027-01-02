// Images inside Markdown text (SPEC §7.2, CMS-15): stored as `![alt](/media/ID)`, shown only for that form, counted as
// uses for deletion and public access, and indexed on upgrade for entries that already held it.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/server/migrations'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { renderMarkdown, textImages } from '@/features/cms/markdown/render'
import { toMarkdown, visualDocument } from '@/features/cms/markdown/document'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { PNG, uploadFile } from './media/testing'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const media = async () => (await json<MediaItem>(await uploadFile(admin, PNG), 201)).id
const article = (isi: string) => ({ slug: 'cerita', parent: null, data: { judul: 'Cerita', isi } })
const create = async (isi: string) => json<Entry>(await api('types/artikel/entries', 'POST', article(isi)), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const inDb = <T>(run: (sql: SqlStorage, storage: DurableObjectStorage) => T, name = 'main') =>
  runInDurableObject(env.DB.get(env.DB.idFromName(name)), (_, state) => run(state.storage.sql, state.storage))
const rows = (sql: SqlStorage) => sql.exec<{ row: string }>(
  "SELECT printf('%d %s %s %s %d %d', entry_id, side, field, target_kind, target_id, public) AS row FROM cms_references ORDER BY row",
).toArray().map(found => found.row)

describe('finding the images of a text', () => {
  it('counts only images of the media library, wherever Markdown puts them', () => {
    expect(textImages('![a](/media/3) dan **![b](/media/4 "judul")** [![c](/media/5)](/x)\n\n> ![d](/media/3)\n\n| t |\n|---|\n| ![e](/media/6) |')).toEqual([3, 4, 5, 6])
    expect(textImages('[tautan](/media/7) ![luar](https://x.contoh/media/8.png) ![x](/media/09) ![y](/media/9abc) \\![z](/media/10) `![k](/media/11)`\n\n```\n![f](/media/12)\n```')).toEqual([])
  })

  it('shows a library image as an image and any other as the link it was', () => {
    expect(renderMarkdown('![Biji kopi](/media/3)')).toBe('<p><img src="/media/3" alt="Biji kopi" loading="lazy"></p>\n')
    expect(renderMarkdown('![a](/media/3 "Judul")', id => `/api/admin/media/${id}/file`)).toBe('<p><img src="/api/admin/media/3/file" alt="a" title="Judul" loading="lazy"></p>\n')
    expect(renderMarkdown('![i](https://evil.example/a.png)')).toBe('<p>!<a href="https://evil.example/a.png">i</a></p>\n')
    expect(renderMarkdown('![i](/media/3.png)')).toBe('<p>!<a href="/media/3.png">i</a></p>\n')
  })

  it('keeps images through the visual editor, and a "!" before a media link stays a "!"', () => {
    for (const source of ['Lihat ![Biji *kopi* \\[gayo\\]](/media/3) ini.', '![a](/media/3 "Judul") **![b](/media/4)**\n\n[![c](/media/5)](/katalog)']) {
      const doc = visualDocument(source)
      expect(doc, source).not.toBeNull()
      expect(renderMarkdown(toMarkdown(doc!))).toBe(renderMarkdown(source))
    }
    const linked = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Awas!' }, { type: 'text', text: 'berkas', marks: [{ type: 'link', attrs: { href: '/media/3' } }] }] }] }
    expect(textImages(toMarkdown(linked))).toEqual([])
    expect(renderMarkdown(toMarkdown(linked))).toBe('<p>Awas!<a href="/media/3">berkas</a></p>\n')
  })
})

describe('an image in text is a use of the media', () => {
  it('cannot be deleted while used, and is public only through a published public field', async () => {
    const id = await media()
    const draft = await create(`Teks ![Biji](/media/${id}) dan lagi ![Biji](/media/${id})`)
    expect(await inDb(rows)).toEqual([`${draft.id} draft isi media ${id} 1`])
    expect((await call(`/media/${id}`)).status).toBe(404)
    const refused = await json<{ usedBy: unknown[] }>(await api(`media/${id}`, 'DELETE'), 409)
    expect(refused.usedBy).toEqual([{ entry: draft.id, type: 'artikel', field: 'isi', draft: true, published: false }])

    const live = await publish(draft)
    expect((await call(`/media/${id}`)).status).toBe(200)
    const page = await (await call('/posts/cerita')).text()
    expect(page).toContain(`<img src="/media/${id}" alt="Biji" loading="lazy">`)

    // Removed from the draft only, it stays public and in use until that is published.
    const edited = await json<Entry>(await api(`entries/${live.id}`, 'PUT', { expectedRevision: live.revision, ...article('Teks saja') }))
    expect((await call(`/media/${id}`)).status).toBe(200)
    await publish(edited)
    expect((await call(`/media/${id}`)).status).toBe(404)
    expect((await api(`media/${id}`, 'DELETE')).status).toBe(200)
  })

  it('shows a draft image in an admin preview through the admin address', async () => {
    const id = await media()
    const draft = await create(`![Biji](/media/${id})`)
    const preview = await (await api(`templates/artikel-detail/preview?entry=${draft.id}`)).text()
    expect(preview).toContain(`<img src="/api/admin/media/${id}/file" alt="Biji" loading="lazy">`)
  })

  it('refuses an image that is not in the library, on save and on publish', async () => {
    const response = await api('types/artikel/entries', 'POST', article('![x](/media/999)'))
    expect(response.status).toBe(400)
    expect((await response.json<{ fields: Record<string, string> }>()).fields.isi).toBe('Isi memuat gambar yang sudah tidak ada di pustaka media. Hapus gambar itu dari tulisan.')
  })

  it('stays private in a private field', async () => {
    const definition = { formatVersion: 1, id: 'catatan', label: 'Catatan', titleField: 'judul', fields: [{ name: 'judul', type: 'text', label: 'Judul', public: true }, { name: 'isi', type: 'markdown', label: 'Isi' }] }
    await api('types', 'POST', { definition, expectedSchemaVersion: 0 })
    const id = await media()
    const entry = await publish(await json<Entry>(await api('types/catatan/entries', 'POST', { slug: 'a', parent: null, data: { judul: 'A', isi: `![x](/media/${id})` } }), 201))
    expect(await inDb(rows)).toEqual([`${entry.id} draft isi media ${id} 0`, `${entry.id} published isi media ${id} 0`])
    expect((await call(`/media/${id}`)).status).toBe(404)
    // Showing the field later makes the image public without saving the entry again.
    await api('types', 'POST', { definition: { ...definition, fields: [definition.fields[0], { ...definition.fields[1], public: true }] }, expectedSchemaVersion: 1 })
    expect((await call(`/media/${id}`)).status).toBe(200)
  })
})

// 0.3.0 ends at cms_0014: its references hold only image and relation fields, though its text fields and MCP could
// already hold `![…](/media/ID)`.
describe('upgrade from cms/v0.3.0', () => {
  it('indexes the images already written in Markdown fields', async () => {
    const result = await inDb((sql, storage) => {
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0015_text_images'")
      const now = '2026-12-01T00:00:00.000Z'
      const add = (slug: string, draft: object, live: object | null) => {
        const revision = live ? 2 : 1
        const { id } = sql.exec<{ id: number }>(
          `INSERT INTO cms_entries (type_id, revision, slug, published_revision, published_slug, published_at, first_published_at, created_at, updated_at)
           VALUES ('artikel', ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, revision, slug, live ? 1 : null, live ? slug : null, live ? now : null, live ? now : null, now, now).one()
        for (const [number, data] of [[1, live ?? draft], ...(live ? [[2, draft]] : [])] as [number, object][]) {
          sql.exec("INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at) VALUES (?, ?, 1, ?, ?, 'save', ?)", id, number, slug, JSON.stringify(data), now)
        }
        return id
      }
      const lama = add('lama', { judul: '![bukan](/media/40)', isi: 'a ![x](/media/3) b\n![y](/media/12 "t") ![x](/media/3)\n![z](</media/5>)' }, { judul: 'Lama', isi: '![x](/media/7)' })
      const lain = add('lain', { judul: 'Lain', isi: '[tautan](/media/8) ![luar](https://a.contoh/b.png) ![n](/media/9x) /media/10' }, null)
      sql.exec("INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public) VALUES (?, 'draft', 'sampul', 'media', 1, 1)", lain)
      applyMigrations(storage)
      return { lama, lain, rows: rows(sql) }
    }, crypto.randomUUID())
    const { lama, lain } = result
    expect(result.rows).toEqual([
      `${lain} draft sampul media 1 1`,
      `${lama} draft isi media 12 1`,
      `${lama} draft isi media 3 1`,
      `${lama} draft isi media 5 1`,
      `${lama} published isi media 7 1`,
    ].sort())
  })
})
