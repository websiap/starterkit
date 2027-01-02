// A backup of a site that uses everything, loaded into an empty database (docs/cms/RECOVERY.md): the same rows, the
// same schema and triggers, and the same pages. The starter's dump writes the file; loading it is what `sqlite3` does.
import { abortAllDurableObjects, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import type { Definition } from '@/features/cms/content-types/contract'
import type { TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { PNG, uploadFile } from '@/features/cms/media/testing'
import { clearPageCache } from '@/features/cms/pages/cache'
import type { SiteSettings } from '@/features/cms/site/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf, loginName } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const main = <T>(run: (storage: DurableObjectStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage))

const create = async (type: string, slug: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data, ...extra }), 201)
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const move = async (entry: Entry, slug: string) =>
  publish(await json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug, parent: entry.draft.parent, data: entry.draft.data })))

const jasa: Definition = {
  formatVersion: 1, id: 'jasa', label: 'Jasa', singular: 'jasa', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'tarif', type: 'text', label: 'Tarif', public: true },
  ],
}
async function saveType(definition: Definition, schemaVersion: number, pages?: { address: string }) {
  const body = { definition, schemaVersion, pages }
  const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', body))
  await json(await api('type-editor', 'POST', { ...body, token: plan.token }), schemaVersion ? 200 : 201)
}

const paket: Definition = {
  formatVersion: 1, id: 'paket', label: 'Paket', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'foto', type: 'gallery', label: 'Foto', public: true },
    { name: 'gudang', type: 'group', label: 'Gudang', fields: [{ name: 'rak', type: 'text', label: 'Rak' }, { name: 'denah', type: 'image', label: 'Denah' }] },
    { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [
      { name: 'isi', type: 'text', label: 'Isi', public: true }, { name: 'modal', type: 'integer', label: 'Modal' },
      { name: 'foto', type: 'image', label: 'Foto varian', public: true },
    ] },
    { name: 'toko', type: 'link', label: 'Toko online', public: true },
    { name: 'surel', type: 'email', label: 'Email toko', public: true },
    { name: 'terkait', type: 'relations', label: 'Terkait', public: true, target: 'artikel', onDelete: 'clear' },
  ],
}

/** Nested values, published, with a draft that differs: its picture and its private values are on no page. */
async function nested(article: number) {
  const picture = async () => (await json<MediaItem>(await uploadFile(admin, PNG), 201)).id
  const [shown, row, private_, draftOnly] = [await picture(), await picture(), await picture(), await picture()]
  await saveType(paket, 0, { address: 'paket' })
  const entry = await publish(await create('paket', 'hemat', {
    nama: 'Hemat', foto: [shown], gudang: { rak: 'RAK-RAHASIA', denah: private_ }, varian: [{ isi: '200 g', modal: 91827, foto: row }],
    toko: 'https://toko.example.test', surel: 'halo@example.test', terkait: [article],
  }))
  await json(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: 'hemat', parent: null,
    data: { ...entry.draft.data, foto: [shown, draftOnly], varian: [...entry.draft.data.varian as object[], { isi: 'DRAF-BARIS' }] } }))
  return { entry: entry.id, shown: [shown, row], hidden: [private_, draftOnly] }
}

/** Something in every CMS table. Returns the public addresses to compare, the moved ones included. */
async function seed(): Promise<{ paths: string[]; nested: Awaited<ReturnType<typeof nested>> }> {
  const image = await json<MediaItem>(await uploadFile(admin, PNG), 201)
  const category = await publish(await create('kategori', 'kabar', { nama: 'Kabar' }))
  const article = await publish(await create('artikel', 'lama', {
    judul: 'Kopi baru', isi: `Lihat ini:\n\n![cangkir](/media/${image.id})`, kategori: category.id,
  }, { seo: { description: 'Keterangan untuk mesin pencari', image: image.id } }))
  await move(article, 'kopi-baru')
  const about = await publish(await create('halaman', 'tentang', { judul: 'Tentang', isi: 'Tentang kami' }))

  await saveType(jasa, 0, { address: 'jasa' })
  const service = await publish(await create('jasa', 'pasang', { nama: 'Pasang', tarif: '75.000' }))
  await move(service, 'pemasangan')
  // Text to number converts the entries and leaves a migration behind; then the whole type moves.
  const priced: Definition = { ...jasa, fields: [jasa.fields[0]!, { name: 'tarif', type: 'integer', label: 'Tarif', public: true, format: 'rupiah' }] }
  await saveType(priced, 1)
  await saveType(priced, 2, { address: 'layanan' })
  await json(await api('migrations', 'POST', { formatVersion: 1, type: 'jasa', baseSchemaVersion: 2, definition: priced, operations: [] }), 201)

  await json(await api('site/menus', 'PUT', {
    header: [{ label: 'Catatan', target: { kind: 'list', type: 'artikel' } }, { label: 'Layanan', target: { kind: 'list', type: 'jasa' } }],
    footer: [{ label: 'Tentang', target: { kind: 'entry', id: about.id } }],
  }))
  await json(await api('site/home', 'PUT', { home: { kind: 'list', type: 'artikel' } }))
  const { look } = await json<SiteSettings>(await api('site'))
  await json(await api('site/look', 'PUT', { ...look, footerText: 'Toko kami', email: 'toko@example.test' }))

  const values = await nested(article.id)
  const paths = [
    '/', '/posts/kopi-baru', '/posts/lama', '/tentang', '/kategori/kabar', `/media/${image.id}`,
    '/layanan', '/layanan/pemasangan', '/jasa', '/jasa/pasang', '/jasa/pemasangan',
    '/sitemap.xml', '/feed.xml', '/robots.txt', '/tidak-ada',
    '/paket', '/paket/hemat', ...[...values.shown, ...values.hidden].map(id => `/media/${id}`),
  ]
  return { paths, nested: values }
}

const pages = async (paths: string[]) => {
  const found: Record<string, [number, string | null, string]> = {}
  for (const path of paths) {
    clearPageCache()
    const response = await call(path)
    found[path] = [response.status, response.headers.get('location'), await response.text()]
  }
  return found
}

/** The CMS tables, indexes, and triggers with their rows and id counters. */
const cmsDatabase = () => main(({ sql }) => {
  const schema = sql.exec<{ type: string; name: string; sql: string }>(
    "SELECT type, name, sql FROM sqlite_master WHERE tbl_name LIKE 'cms!_%' ESCAPE '!' AND sql IS NOT NULL ORDER BY type, name",
  ).toArray()
  const rows = Object.fromEntries(schema.filter(object => object.type === 'table')
    .map(({ name }) => [name, [...sql.exec(`SELECT * FROM ${name}`).raw()].map(row => JSON.stringify(row)).sort()]))
  const sequence = sql.exec("SELECT name, seq FROM sqlite_sequence WHERE name LIKE 'cms!_%' ESCAPE '!' ORDER BY name").toArray()
  return { schema, rows, sequence }
})

const dump = async () => (await main(({ sql }) => [...dumpChunks(sql, { appName: 'Ruang', username: 'owner', now: new Date() })])).join('')

/**
 * Replaces the whole database with the file, in one transaction as tests/backup-dump.test.ts does (Durable Object
 * SQLite refuses the file's BEGIN, COMMIT, and PRAGMA lines), then restarts the object: it migrates at the start.
 */
async function restore(file: string) {
  const body = file.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n')
  await main(storage => storage.deleteAll())
  await main(storage => {
    expect(storage.sql.exec("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'cms!_%' ESCAPE '!'").one().n).toBe(0)
    storage.transactionSync(() => {
      storage.sql.exec('PRAGMA defer_foreign_keys = ON')
      storage.sql.exec(body)
    })
  })
  await abortAllDurableObjects()
  clearPageCache()
}

/** Sessions are not in a backup: the restored account signs in again. */
async function signIn() {
  const response = await call('/api/auth/login', { method: 'POST', body: { username: loginName('owner'), password: PASSWORD } })
  expect(response.status).toBe(200)
  admin = cookieOf(response)
}

describe('a backup of a site that uses everything', () => {
  it('restores every CMS row, the triggers, and the same public pages', async () => {
    const { paths, nested } = await seed()
    const drafts = await json<Entry>(await api(`entries/${nested.entry}`))
    const before = { database: await cmsDatabase(), pages: await pages(paths) }
    // A table added later and not filled here fails: extend seed().
    expect(Object.entries(before.database.rows).filter(([, rows]) => !rows.length).map(([name]) => name)).toEqual([])
    expect(before.database.schema.filter(object => object.type === 'trigger').map(object => object.name)).toEqual(['cms_media_added', 'cms_media_removed'])
    // The comparison means something: real pages, real redirects, one page that is not there.
    expect(paths.map(path => before.pages[path]![0])).toEqual([200, 200, 301, 200, 200, 200, 200, 200, 301, 301, 301, 200, 200, 200, 404, 200, 200, 200, 200, 404, 404])
    for (const hidden of ['RAK-RAHASIA', '91827', 'DRAF-BARIS']) expect(before.pages['/paket/hemat']![2]).not.toContain(hidden)
    expect(before.pages['/posts/lama']![1]).toContain('/posts/kopi-baru')
    expect(before.pages['/jasa']![1]).toContain('/layanan')
    expect(before.pages['/jasa/pasang']![1]).toContain('/layanan/pemasangan')

    await restore(await dump())

    expect(await cmsDatabase()).toEqual(before.database)
    expect(await pages(paths)).toEqual(before.pages)

    await signIn()
    const total = async () => (await json<{ total: number }>(await api('media'))).total
    expect(await total()).toBe(5)
    const added = await json<MediaItem>(await uploadFile(admin, PNG), 201)
    expect(await total()).toBe(6)
    await json(await api(`media/${added.id}`, 'DELETE'))
    expect(await total()).toBe(5)
    // Draft and published values come back separate, and what only a draft or a private field uses is still in use.
    const restored = await json<Entry>(await api(`entries/${nested.entry}`))
    expect([restored.draft.data, restored.published!.data]).toEqual([drafts.draft.data, drafts.published!.data])
    for (const id of [...nested.shown, ...nested.hidden]) expect((await api(`media/${id}`, 'DELETE')).status).toBe(409)
    // A revision from before the draft change is restored whole.
    const back = await json<Entry & { leftOut: string[] }>(await api(`entries/${nested.entry}/restore`, 'POST', { expectedRevision: restored.revision, revision: 1 }))
    expect([back.leftOut, back.draft.data]).toEqual([[], drafts.published!.data])
    expect((await create('kategori', 'baru', { nama: 'Baru' })).id).toBeGreaterThan(0)
  })

  it('made by 0.5.0 gets the later migration when the restored Worker starts', async () => {
    const category = await publish(await create('kategori', 'kabar', { nama: 'Kabar' }))
    await publish(await create('artikel', 'kopi', { judul: 'Kopi', isi: 'Isi', kategori: category.id }))
    const paths = ['/', '/posts/kopi', '/kategori/kabar', '/tidak-ada']
    const before = await pages(paths)
    // The schema 0.5.0 built: everything but cms_0020.
    await main(({ sql }) => {
      sql.exec('DROP TABLE cms_standard_templates')
      sql.exec('DROP TABLE cms_page_redirects')
      sql.exec("DELETE FROM _migrations WHERE name = 'cms_0020_standard_pages'")
    })
    const old = await dump()
    expect(old).not.toContain('cms_standard_templates')

    await restore(old)

    expect(await pages(paths)).toEqual(before)
    const { rows } = await cmsDatabase()
    expect(rows.cms_standard_templates!.map(row => JSON.parse(row)[0])).toEqual(['artikel-daftar', 'artikel-detail', 'halaman-detail', 'kategori-detail'])
    expect(rows.cms_page_redirects).toEqual([])
  })
})
