// The reference table (SPEC §7.1): which media and entries each entry's draft and published revision uses. Every write
// that changes a revision, the published pointer, or a field's public flag keeps it right.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, DryRun } from '@/features/cms/content-types/contract'
import type { Entry } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import type { Migration, MigrationDryRun } from '@/features/cms/migrations/contract'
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
const publicStatus = async (id: number) => (await call(`/media/${id}`)).status

const kategori = { formatVersion: 1, id: 'merek', label: 'Merek', titleField: 'nama', fields: [{ name: 'nama', type: 'text', label: 'Nama', public: true }] }
const produk = (overrides: Record<string, object> = {}) => ({
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', public: true },
    { name: 'foto', type: 'image', label: 'Foto', public: true },
    { name: 'scan', type: 'image', label: 'Scan nota' },
    { name: 'merek', type: 'relation', label: 'Merek', target: 'merek', onDelete: 'clear', public: true },
  ].map(field => ({ ...field, ...overrides[field.name] })),
})
async function activate(definition: object) {
  const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', definition))
  const response = await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })
  expect(response.ok, await response.clone().text()).toBe(true)
}

const create = async (type: string, slug: string, data: Record<string, unknown>) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent: null, data }), 201)
const save = async (entry: Entry, data: Record<string, unknown>) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: entry.draft.slug, parent: null, data }))
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const unpublish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/unpublish`, 'POST', { expectedRevision: entry.revision }))
const current = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}`))
const remove = async (entry: Entry) => json(await api(`entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE'))

const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

/** The table's rows for an entry as `side field:target`, with `+` on a public field. */
const rowsOf = (entry: { id: number }) => inDb(sql => sql.exec<{ side: string; field: string; target_kind: string; target_id: number; public: number }>(
  'SELECT side, field, target_kind, target_id, public FROM cms_references WHERE entry_id = ? ORDER BY side, field', entry.id,
).toArray().map(row => `${row.side} ${row.field}:${row.target_kind} ${row.target_id}${row.public ? '+' : ''}`))

/** What the table must hold, derived again from every draft and published revision and the active definitions. */
const derived = () => inDb((sql) => {
  const definitions = new Map(sql.exec<{ type_id: string; definition: string }>(
    'SELECT r.type_id, r.definition FROM cms_schema_revisions r JOIN cms_types t ON t.id = r.type_id AND t.schema_version = r.version',
  ).toArray().map(row => [row.type_id, JSON.parse(row.definition) as Definition]))
  const revisions = sql.exec<{ entry: number; type: string; side: string; data: string }>(
    `SELECT e.id AS entry, e.type_id AS type, 'draft' AS side, r.data FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.revision
     UNION ALL SELECT e.id, e.type_id, 'published', r.data FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.published_revision`,
  ).toArray()
  return revisions.flatMap(({ entry, type, side, data }) => definitions.get(type)!.fields.flatMap((field) => {
    const value = (JSON.parse(data) as Record<string, unknown>)[field.name]
    if ((field.type !== 'image' && field.type !== 'relation') || typeof value !== 'number') return []
    return [`${entry} ${side} ${field.name} ${field.type === 'image' ? 'media' : 'entry'} ${value} ${field.public ? 1 : 0}`]
  })).sort()
})
const stored = () => inDb(sql => sql.exec<Record<string, string | number>>('SELECT entry_id, side, field, target_kind, target_id, public FROM cms_references').toArray()
  .map(row => `${row.entry_id} ${row.side} ${row.field} ${row.target_kind} ${row.target_id} ${row.public}`).sort())
const expectInStep = async () => expect(await stored()).toEqual(await derived())

describe('reference table', () => {
  beforeEach(async () => { await activate(kategori); await activate(produk()) })

  it('follows create, save, publish, unpublish, restore, clear, and delete', async () => {
    const [first, second, scan] = [await media(), await media(), await media()]
    const brand = await publish(await create('merek', 'kita', { nama: 'Kita' }))
    let entry = await create('produk', 'kopi', { nama: 'Kopi', foto: first, scan, merek: brand.id })
    expect(await rowsOf(entry)).toEqual([`draft foto:media ${first}+`, `draft merek:entry ${brand.id}+`, `draft scan:media ${scan}`])

    entry = await publish(entry)
    expect((await rowsOf(entry)).filter(row => row.startsWith('published'))).toHaveLength(3)
    await expectInStep()

    entry = await save(entry, { nama: 'Kopi', foto: second })
    expect(await rowsOf(entry)).toEqual([`draft foto:media ${second}+`, `published foto:media ${first}+`, `published merek:entry ${brand.id}+`, `published scan:media ${scan}`])

    entry = await unpublish(entry)
    expect(await rowsOf(entry)).toEqual([`draft foto:media ${second}+`])
    expect(await publicStatus(first)).toBe(404)

    entry = await json<Entry>(await api(`entries/${entry.id}/restore`, 'POST', { expectedRevision: entry.revision, revision: 1 }))
    expect(await rowsOf(entry)).toEqual([`draft foto:media ${first}+`, `draft merek:entry ${brand.id}+`, `draft scan:media ${scan}`])
    await expectInStep()

    // Clearing a deleted target rewrites both revisions.
    entry = await save(await publish(entry), { nama: 'Kopi', foto: second, merek: brand.id })
    await remove(await current(brand))
    entry = await current(entry)
    expect((await rowsOf(entry)).filter(row => row.includes('merek'))).toEqual([])
    await expectInStep()

    await remove(entry)
    expect(await stored()).toEqual([])
  })

  it('never serves an image through a field that an activation made private', async () => {
    const photo = await media()
    const entry = await publish(await create('produk', 'kopi', { nama: 'Kopi', foto: photo }))
    expect(await publicStatus(photo)).toBe(200)

    await activate(produk({ foto: { public: false } }))
    expect(await rowsOf(entry)).toEqual([`draft foto:media ${photo}`, `published foto:media ${photo}`])
    expect(await publicStatus(photo)).toBe(404)
    await expectInStep()

    await activate(produk())
    expect(await publicStatus(photo)).toBe(200)
    await expectInStep()
  })

  it('follows a migration that renames a field and makes it private, also for entries it does not change', async () => {
    const photo = await media()
    const withPhoto = await publish(await create('produk', 'kopi', { nama: 'Kopi', foto: photo }))
    const scanned = await publish(await create('produk', 'teh', { nama: 'Teh', scan: photo }))
    const definition = { ...produk(), fields: produk().fields.map(field => field.name === 'foto' ? { ...field, name: 'gambar' } : field.name === 'scan' ? { ...field, public: true } : field) }
    const migration = await json<Migration>(await api('migrations', 'POST', {
      formatVersion: 1, type: 'produk', baseSchemaVersion: 1, definition, operations: [{ op: 'rename', from: 'foto', to: 'gambar' }],
    }), 201)
    const run = await json<MigrationDryRun>(await api(`migrations/${migration.id}/dry-run`, 'POST'))
    expect(run.entries.map(item => item.id)).toEqual([withPhoto.id])
    await json(await api(`migrations/${migration.id}/activate`, 'POST', { revision: run.revision, expectedSchemaVersion: run.baseVersion, token: run.token }))

    expect(await rowsOf(withPhoto)).toEqual([`draft gambar:media ${photo}+`, `published gambar:media ${photo}+`])
    // `scan` became public without any of its values changing.
    expect(await rowsOf(scanned)).toEqual([`draft scan:media ${photo}+`, `published scan:media ${photo}+`])
    await expectInStep()
    const usedBy = (await json<{ usedBy: { field: string }[] }>(await api(`media/${photo}`))).usedBy
    expect(usedBy.map(use => use.field).sort()).toEqual(['gambar', 'scan'])
  })
})
