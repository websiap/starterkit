// Content type definitions: import with a dry run, activation with the expected schema version, and export (Step 1.1).
import { beforeEach, describe, expect, it } from 'vitest'
import type { ContentType, ContentTypeSummary, DefinitionError, DryRun } from '@/features/cms/content-types/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/types${path}`, { method, body, cookie: admin })
const dryRun = (definition: unknown) => api('/dry-run', 'POST', definition)
const activate = (definition: unknown, expectedSchemaVersion: number) => api('', 'POST', { definition, expectedSchemaVersion })
// Without the built-in types (builtin.ts), which every database starts with.
const list = async () => (await (await api('')).json<ContentTypeSummary[]>()).filter(type => !['artikel', 'halaman', 'kategori'].includes(type.id))
const errorsOf = async (response: Response) => {
  expect(response.status).toBe(400)
  return (await response.json<{ errors: DefinitionError[] }>()).errors
}

const produk = () => ({
  formatVersion: 1,
  id: 'produk',
  label: 'Produk',
  titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 80 },
    { name: 'harga', type: 'integer', label: 'Harga (Rp)', min: 0, public: true },
    { name: 'foto', type: 'image', label: 'Foto produk', public: true },
    { name: 'deskripsi', type: 'markdown', label: 'Deskripsi', public: true },
  ],
})

describe('access', () => {
  it('limits content type APIs to admins', async () => {
    const member = await accountSession(admin)
    for (const [path, method] of [['', 'GET'], ['', 'POST'], ['/dry-run', 'POST'], ['/produk', 'GET'], ['/produk/export', 'GET']] as const) {
      expect((await call(`/api/admin/types${path}`, { method, body: method === 'POST' ? {} : undefined, cookie: member })).status).toBe(403)
      expect((await call(`/api/admin/types${path}`, { method, body: method === 'POST' ? {} : undefined })).status).toBe(401)
    }
  })
})

describe('import and activation', () => {
  it('dry-runs a new type without writing, then activates it at version 1', async () => {
    const response = await dryRun(produk())
    expect(response.status).toBe(200)
    const { dryRun: report } = await response.json<{ dryRun: DryRun }>()
    expect(report).toMatchObject({ isNew: true, baseVersion: 0, conflicts: [] })
    expect(report.changes.map(change => change.field)).toEqual(['nama', 'harga', 'foto', 'deskripsi'])
    expect(await list()).toEqual([])

    const created = await activate(produk(), report.baseVersion)
    expect(created.status).toBe(201)
    expect(await created.json<ContentType>()).toMatchObject({ id: 'produk', schemaVersion: 1, definition: produk(), history: [{ version: 1, createdBy: 'owner' }] })
    expect(await list()).toMatchObject([{ id: 'produk', label: 'Produk', schemaVersion: 1, hierarchical: false, fieldCount: 4 }])
  })

  it('exports the stored definition, and re-importing it adds no revision', async () => {
    await activate({ ...produk(), fields: produk().fields.map(({ public: isPublic, ...field }) => ({ public: isPublic, ...field, label: ` ${field.label} ` })) }, 0)
    const exported = await api('/produk/export')
    expect(exported.headers.get('Content-Disposition')).toBe('attachment; filename="produk.json"')
    const file = await exported.json()
    expect(file).toEqual(produk())

    const again = await activate(file, 1)
    expect(again.status).toBe(200)
    expect((await again.json<ContentType>()).schemaVersion).toBe(1)
  })

  it('reports compatible changes and activates them as a new schema version', async () => {
    await activate(produk(), 0)
    const next = produk()
    next.label = 'Barang'
    next.fields.reverse()
    next.fields.push({ name: 'stok', type: 'integer', label: 'Stok', min: 0, public: false })
    next.fields[0]!.label = 'Keterangan'

    const { dryRun: report } = await (await dryRun(next)).json<{ dryRun: DryRun }>()
    expect(report).toMatchObject({ isNew: false, baseVersion: 1, conflicts: [] })
    expect(report.changes.map(change => change.message)).toEqual([
      'Label tipe “Produk” menjadi “Barang”.',
      'Label field “Deskripsi” menjadi “Keterangan”.',
      'Field baru “Stok” (Bilangan bulat).',
      'Urutan field berubah.',
    ])

    const updated = await activate(next, report.baseVersion)
    expect(updated.status).toBe(200)
    const type = await updated.json<ContentType>()
    expect(type.schemaVersion).toBe(2)
    expect(type.history.map(revision => revision.version)).toEqual([2, 1])
    expect(await (await api('/produk')).json<ContentType>()).toEqual(type)
  })

  it('refuses a stale activation and leaves the active schema unchanged', async () => {
    await activate(produk(), 0)
    const stale = (await (await dryRun({ ...produk(), label: 'Lama' })).json<{ dryRun: DryRun }>()).dryRun
    expect((await activate({ ...produk(), label: 'Baru' }, 1)).status).toBe(200)

    const response = await activate({ ...produk(), label: 'Lama' }, stale.baseVersion)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ schemaVersion: 2 })
    const created = await activate(produk(), 0)
    expect(created.status).toBe(409)
    expect((await (await api('/produk')).json<ContentType>()).definition.label).toBe('Baru')
  })

  it('checks relation targets against active types', async () => {
    const kategori = { formatVersion: 1, id: 'rubrik', label: 'Kategori', titleField: 'nama', hierarchical: true, fields: [{ name: 'nama', type: 'text', label: 'Nama' }] }
    const withRelation = { ...produk(), fields: [...produk().fields, { name: 'kategori', type: 'relation', label: 'Kategori', target: 'rubrik', onDelete: 'clear' }] }
    expect(await errorsOf(await dryRun(withRelation))).toEqual([{ path: 'fields[4].target', message: 'Tipe “rubrik” tidak ada.' }])
    expect((await activate(withRelation, 0)).status).toBe(400)
    expect(await list()).toEqual([])

    expect((await activate(kategori, 0)).status).toBe(201)
    expect((await activate(withRelation, 0)).status).toBe(201)
    const self = { ...kategori, fields: [...kategori.fields, { name: 'induk_lain', type: 'relation', label: 'Terkait', target: 'rubrik' }] }
    expect((await activate(self, 1)).status).toBe(200)
  })
})

describe('definition contract', () => {
  const pathsOf = async (definition: unknown) => {
    const response = await dryRun(definition)
    return response.status === 200 ? [] : (await errorsOf(response)).map(error => error.path)
  }
  const withField = (field: Record<string, unknown>) => ({ ...produk(), fields: [...produk().fields, field] })

  it('rejects unknown keys, bad names, reserved and duplicate fields, and a bad titleField', async () => {
    expect(await pathsOf({ ...produk(), formatVersion: 2, id: 'Produk', label: ' ', extra: 1, hierarchical: 'ya' }))
      .toEqual(['extra', 'formatVersion', 'id', 'label', 'hierarchical'])
    expect(await pathsOf(withField({ name: 'slug', type: 'text', label: 'Slug' }))).toEqual(['fields[4].name'])
    expect(await pathsOf(withField({ name: 'nama', type: 'text', label: 'Lagi' }))).toEqual(['fields[4].name'])
    expect(await pathsOf(withField({ name: 'Bad-Name', type: 'text', label: 'X' }))).toEqual(['fields[4].name'])
    expect(await pathsOf(withField({ name: 'x', type: 'color', label: 'X' }))).toEqual(['fields[4].type'])
    expect(await pathsOf({ ...produk(), titleField: 'harga' })).toEqual(['titleField'])
    expect(await pathsOf({ ...produk(), titleField: 'tidak_ada' })).toEqual(['titleField'])
    expect(await pathsOf({ ...produk(), fields: [] })).toEqual(['fields'])
    expect(await pathsOf({ ...produk(), fields: Array.from({ length: 51 }, (_, i) => ({ name: `f${i}`, type: 'text', label: 'F' })) })).toEqual(['fields'])
    expect(await pathsOf([])).toEqual(['$'])
  })

  it('accepts only the documented properties per field type, with valid values', async () => {
    expect(await pathsOf(withField({ name: 'x', type: 'image', label: 'X', maxLength: 10 }))).toEqual(['fields[4].maxLength'])
    expect(await pathsOf(withField({ name: 'x', type: 'text', label: 'X', maxLength: 2001 }))).toEqual(['fields[4].maxLength'])
    expect(await pathsOf(withField({ name: 'x', type: 'text', label: 'X', maxLength: 3, default: 'abcd' }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'text', label: 'X', default: 'a'.repeat(201) }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'markdown', label: 'X', maxLength: 100_000 }))).toEqual([])
    expect(await pathsOf(withField({ name: 'x', type: 'integer', label: 'X', min: 5, max: 1 }))).toEqual(['fields[4].min'])
    expect(await pathsOf(withField({ name: 'x', type: 'integer', label: 'X', min: 0, default: -1 }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'boolean', label: 'X', default: 'true' }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'date', label: 'X', default: '2026-02-30' }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'date', label: 'X', default: '2026-02-28' }))).toEqual([])
    expect(await pathsOf(withField({ name: 'x', type: 'select', label: 'X', options: ['a', 'b'], default: 'c' }))).toEqual(['fields[4].default'])
    expect(await pathsOf(withField({ name: 'x', type: 'select', label: 'X', options: ['a', 'a'] }))).toEqual(['fields[4].options'])
    expect(await pathsOf(withField({ name: 'x', type: 'select', label: 'X', options: Array.from({ length: 101 }, (_, i) => `o${i}`) }))).toEqual(['fields[4].options'])
    expect(await pathsOf(withField({ name: 'x', type: 'relation', label: 'X', target: 'produk', onDelete: 'cascade' }))).toEqual(['fields[4].onDelete'])
    expect(await pathsOf(withField({ name: 'x', type: 'text', label: 'X', required: 'ya' }))).toEqual(['fields[4].required'])
  })

  it('limits the size of a definition', async () => {
    const fields = Array.from({ length: 50 }, (_, i) => ({ name: `f${i}`, type: 'select', label: 'F', options: Array.from({ length: 10 }, (_, j) => `${'o'.repeat(190)}${j}`) }))
    expect(await errorsOf(await dryRun({ ...produk(), titleField: 'nama', fields: [{ name: 'nama', type: 'text', label: 'Nama' }, ...fields.slice(1)] })))
      .toEqual([{ path: '$', message: 'Definisi melebihi 64 KB.' }])
  })

  it('answers bad requests and unknown types', async () => {
    expect((await call('/api/admin/types/dry-run', { method: 'POST', cookie: admin, headers: { 'Content-Type': 'application/json' }, body: undefined })).status).toBe(400)
    expect((await activate(produk(), -1)).status).toBe(400)
    expect((await api('', 'POST', { definition: produk() })).status).toBe(400)
    expect((await api('/tidak-ada')).status).toBe(404)
    expect((await api('/Bad_ID/export')).status).toBe(404)
  })
})
