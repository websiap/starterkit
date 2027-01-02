// Entries: drafts, publication, restore, deletion, slug scope, parents, relation onDelete, and the content type dry run
// against existing entries (Step 1.2).
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DryRun } from '@/features/cms/content-types/contract'
import type { Entry, EntrySummary } from '@/features/cms/entries/contract'
import type { ListPage } from '@/features/list/contract'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const activate = async (definition: Record<string, unknown>) => {
  const { dryRun } = await (await api('types/dry-run', 'POST', definition)).json<{ dryRun: DryRun }>()
  const response = await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })
  expect(response.ok, await response.clone().text()).toBe(true)
}
const create = (type: string, body: Record<string, unknown>) => api(`types/${type}/entries`, 'POST', { slug: '', parent: null, ...body })
const created = async (type: string, body: Record<string, unknown>) => {
  const response = await create(type, body)
  expect(response.status, await response.clone().text()).toBe(201)
  return response.json<Entry>()
}
const save = (entry: Pick<Entry, 'id' | 'revision'>, body: Record<string, unknown>) =>
  api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: '', parent: null, ...body })
const action = (entry: Pick<Entry, 'id' | 'revision'>, name: 'publish' | 'unpublish' | 'restore', body: Record<string, unknown> = {}) =>
  api(`entries/${entry.id}/${name}`, 'POST', { expectedRevision: entry.revision, ...body })
const ok = async (response: Response) => {
  expect(response.status, await response.clone().text()).toBe(200)
  return response.json<Entry>()
}
const get = async (id: number) => (await api(`entries/${id}`)).json<Entry>()
const remove = (entry: Pick<Entry, 'id' | 'revision'>) => api(`entries/${entry.id}?expectedRevision=${entry.revision}`, 'DELETE')
const fieldsOf = async (response: Response) => {
  expect(response.status).toBe(400)
  return (await response.json<{ fields: Record<string, string> }>()).fields
}
const published = (type: string, path: string) => database(env).cmsFindPublishedEntry(type, path)

const produk = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 80 },
    { name: 'harga', type: 'integer', label: 'Harga', min: 0, public: true },
    { name: 'catatan', type: 'textarea', label: 'Catatan internal' },
    { name: 'ukuran', type: 'select', label: 'Ukuran', options: ['250 g', '1 kg'], public: true },
    { name: 'foto', type: 'image', label: 'Foto' },
  ],
}
const halaman = {
  formatVersion: 1, id: 'dokumen', label: 'Halaman', titleField: 'judul', hierarchical: true,
  fields: [{ name: 'judul', type: 'text', label: 'Judul', required: true, public: true }],
}

describe('access', () => {
  it('limits entry APIs to admins', async () => {
    await activate(produk)
    const entry = await created('produk', { data: { nama: 'Kopi' } })
    const member = await accountSession(admin)
    for (const [path, method] of [['types/produk/entries', 'GET'], ['types/produk/entries', 'POST'], [`entries/${entry.id}`, 'GET'],
      [`entries/${entry.id}`, 'PUT'], [`entries/${entry.id}/publish`, 'POST'], [`entries/${entry.id}?expectedRevision=1`, 'DELETE']] as const) {
      const body = method === 'POST' || method === 'PUT' ? {} : undefined
      expect((await call(`/api/admin/${path}`, { method, body, cookie: member })).status).toBe(403)
      expect((await call(`/api/admin/${path}`, { method, body })).status).toBe(401)
    }
  })
})

describe('drafts and publication', () => {
  beforeEach(() => activate(produk))

  it('creates a draft, suggests a slug, and validates fields against the active schema', async () => {
    const entry = await created('produk', { data: { nama: 'Kopi Gayo Ñame', harga: 85000, catatan: '' } })
    expect(entry).toMatchObject({ type: 'produk', status: 'draft', revision: 1, publishedRevision: null, published: null })
    expect(entry.draft).toMatchObject({ slug: 'kopi-gayo-name', parent: null, data: { nama: 'Kopi Gayo Ñame', harga: 85000 }, schemaVersion: 1, createdBy: 'owner' })

    expect(await fieldsOf(await create('produk', { data: { harga: -1, ukuran: '5 kg', foto: 'x', warna: 'merah', nama: 'x'.repeat(81) } }))).toEqual({
      nama: 'Nama paling panjang 80 karakter (sekarang 81).',
      harga: 'Harga paling kecil 0.',
      ukuran: 'Ukuran harus salah satu dari: 250 g, 1 kg.',
      foto: 'Foto harus ID media.',
      warna: 'Ada isian yang sudah tidak dipakai di Produk. Muat ulang halaman ini, lalu coba lagi.',
    })
    expect(await fieldsOf(await create('produk', { data: { harga: '85.000' } }))).toMatchObject({ nama: 'Nama wajib diisi.', harga: 'Harga harus bilangan bulat.' })
    expect(await fieldsOf(await create('produk', { slug: 'Bad Slug', data: { nama: 'A' } }))).toHaveProperty('slug')
    expect(await fieldsOf(await create('produk', { slug: 'admin', data: { nama: 'A' } }))).toEqual({ slug: 'Alamat “admin” dipakai aplikasi. Pilih alamat halaman lain.' })
    expect(await fieldsOf(await create('produk', { parent: entry.id, data: { nama: 'A' } }))).toEqual({ parent: 'Produk tidak berjenjang, jadi tidak punya induk.' })
    expect(await fieldsOf(await create('produk', { data: { nama: 'x'.repeat(10), catatan: 'x'.repeat(2001) } }))).toHaveProperty('catatan')
    expect((await create('tidak-ada', { data: {} })).status).toBe(404)
    expect((await api('types/produk/entries')).ok && (await (await api('types/produk/entries')).json<ListPage<EntrySummary>>()).total).toBe(1)
  })

  it('keeps a draft private until publish, and publish replaces the live revision', async () => {
    const entry = await created('produk', { slug: 'kopi', data: { nama: 'Kopi', harga: 85000, catatan: 'stok tipis' } })
    expect(await published('produk', 'kopi')).toBeNull()

    const live = await ok(await action(entry, 'publish'))
    expect(live).toMatchObject({ status: 'published', publishedRevision: 1 })
    expect(await published('produk', 'kopi')).toMatchObject({ id: entry.id, slug: 'kopi', data: { nama: 'Kopi', harga: 85000 } })
    expect((await published('produk', 'kopi'))!.data).not.toHaveProperty('catatan')

    const edited = await ok(await save(live, { slug: 'kopi-gayo', data: { nama: 'Kopi Gayo', harga: 90000 } }))
    expect(edited).toMatchObject({ status: 'changed', revision: 2, publishedRevision: 1 })
    expect(await published('produk', 'kopi')).toMatchObject({ data: { nama: 'Kopi', harga: 85000 } })
    expect(await published('produk', 'kopi-gayo')).toBeNull()

    const republished = await ok(await action(edited, 'publish'))
    expect(republished).toMatchObject({ status: 'published', publishedRevision: 2 })
    expect(await published('produk', 'kopi')).toBeNull()
    expect(await published('produk', 'kopi-gayo')).toMatchObject({ data: { nama: 'Kopi Gayo', harga: 90000 } })

    const hidden = await ok(await action(republished, 'unpublish'))
    expect(hidden).toMatchObject({ status: 'draft', publishedRevision: null, revision: 2 })
    expect(await published('produk', 'kopi-gayo')).toBeNull()
    expect(hidden.history.map(revision => revision.revision)).toEqual([2, 1])
  })

  it('refuses stale writes without changing the entry', async () => {
    const entry = await created('produk', { data: { nama: 'Kopi' } })
    const newer = await ok(await save(entry, { slug: 'kopi', data: { nama: 'Kopi Baru' } }))

    for (const response of [await save(entry, { data: { nama: 'Kopi Lama' } }), await action(entry, 'publish'), await action(entry, 'restore', { revision: 1 }), await remove(entry)]) {
      expect(response.status).toBe(409)
      expect((await response.json<{ current: Entry }>()).current).toMatchObject({ revision: 2, draft: { data: { nama: 'Kopi Baru' } } })
    }
    expect(await get(entry.id)).toEqual(newer)
    expect((await api(`entries/${entry.id}`, 'PUT', { slug: '', parent: null, data: {} })).status).toBe(400)
  })

  it('restores a past revision as a new draft without publishing it', async () => {
    const first = await ok(await action(await created('produk', { slug: 'kopi', data: { nama: 'Kopi', harga: 1 } }), 'publish'))
    const second = await ok(await save(first, { slug: 'kopi', data: { nama: 'Kopi Dua', harga: 2 } }))
    const restored = await ok(await action(second, 'restore', { revision: 1 }))
    expect(restored).toMatchObject({ revision: 3, publishedRevision: 1, status: 'changed', draft: { action: 'restore', data: { nama: 'Kopi', harga: 1 } } })
    expect((await action(restored, 'restore', { revision: 9 })).status).toBe(404)
  })

  it('checks old revisions against the active schema on restore and publish', async () => {
    const entry = await created('produk', { slug: 'kopi', data: { nama: 'Kopi', harga: 5 } })
    const draft = await ok(await save(entry, { slug: 'kopi', data: { nama: 'Kopi' } }))
    await activate({ ...produk, fields: produk.fields.map(field => field.name === 'harga' ? { ...field, min: 10 } : field) })
    // The old price no longer fits: the restore leaves it out and says so.
    const restored = await ok(await action(draft, 'restore', { revision: 1 }))
    expect([restored.draft.data, (restored as Entry & { leftOut: string[] }).leftOut]).toEqual([{ nama: 'Kopi' }, ['Harga']])
    expect((await action(restored, 'publish')).status).toBe(200)
  })
})

describe('slug scope', () => {
  it('keeps slugs unique per type against drafts and published revisions', async () => {
    await activate(produk)
    await activate({ ...produk, id: 'jasa', label: 'Jasa' })
    const kopi = await ok(await action(await created('produk', { slug: 'kopi', data: { nama: 'Kopi' } }), 'publish'))
    await ok(await save(kopi, { slug: 'kopi-baru', data: { nama: 'Kopi' } }))

    expect(await fieldsOf(await create('produk', { slug: 'kopi', data: { nama: 'Lain' } }))).toEqual({ slug: 'Alamat halaman “kopi” sudah dipakai Produk “Kopi”.' })
    expect(await fieldsOf(await create('produk', { slug: 'kopi-baru', data: { nama: 'Lain' } }))).toHaveProperty('slug')
    await created('jasa', { slug: 'kopi', data: { nama: 'Jasa kopi' } })
  })

  it('scopes slugs to siblings in a hierarchical type, and walks published ancestors for public paths', async () => {
    await activate(halaman)
    const about = await created('dokumen', { slug: 'tentang', data: { judul: 'Tentang' } })
    const team = await created('dokumen', { slug: 'tim', parent: about.id, data: { judul: 'Tim' } })
    await created('dokumen', { slug: 'tim', data: { judul: 'Tim di akar' } })
    expect(await fieldsOf(await create('dokumen', { slug: 'tim', parent: about.id, data: { judul: 'Lagi' } }))).toEqual({ slug: 'Alamat halaman “tim” sudah dipakai Halaman “Tim” di tingkat yang sama.' })
    await created('dokumen', { slug: 'admin', parent: about.id, data: { judul: 'Admin di bawah' } })

    await ok(await action(team, 'publish'))
    expect(await published('dokumen', 'tentang/tim')).toBeNull()
    await ok(await action(about, 'publish'))
    expect(await published('dokumen', 'tentang/tim')).toMatchObject({ id: team.id, path: 'tentang/tim' })
    expect(await published('dokumen', 'tim')).toBeNull()
  })
})

describe('parents', () => {
  beforeEach(() => activate(halaman))

  it('rejects a missing parent and a cycle in the draft or published tree', async () => {
    const a = await created('dokumen', { slug: 'a', data: { judul: 'A' } })
    const b = await created('dokumen', { slug: 'b', parent: a.id, data: { judul: 'B' } })
    expect(await fieldsOf(await create('dokumen', { slug: 'c', parent: 999, data: { judul: 'C' } }))).toEqual({ parent: 'Induk tidak ditemukan.' })
    expect(await fieldsOf(await save(a, { slug: 'a', parent: a.id, data: { judul: 'A' } }))).toEqual({ parent: 'Halaman tidak bisa jadi induk dirinya sendiri.' })
    expect(await fieldsOf(await save(a, { slug: 'a', parent: b.id, data: { judul: 'A' } }))).toHaveProperty('parent')

    // Published: A under B, while B's draft moves to the root and its published revision stays under A.
    const bLive = await ok(await action(b, 'publish'))
    const bRoot = await ok(await save(bLive, { slug: 'b', parent: null, data: { judul: 'B' } }))
    const aUnderB = await ok(await save(a, { slug: 'a', parent: bRoot.id, data: { judul: 'A' } }))
    expect(await fieldsOf(await action(aUnderB, 'publish'))).toHaveProperty('parent')
  })

  it('blocks deleting an entry with children', async () => {
    const a = await created('dokumen', { slug: 'a', data: { judul: 'A' } })
    const b = await created('dokumen', { slug: 'b', parent: a.id, data: { judul: 'B' } })
    const response = await remove(a)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ blocked: { children: [b.id], references: [] } })
    expect((await remove(b)).status).toBe(200)
    expect(await (await remove(a)).json()).toEqual({ deleted: true, cleared: [] })
    expect((await api(`entries/${a.id}`)).status).toBe(404)
  })
})

describe('relations', () => {
  const kategori = { formatVersion: 1, id: 'rubrik', label: 'Kategori', titleField: 'nama', fields: [{ name: 'nama', type: 'text', label: 'Nama', public: true }] }
  const artikel = (onDelete: 'restrict' | 'clear') => ({
    formatVersion: 1, id: 'tulisan', label: 'Artikel', titleField: 'judul',
    fields: [{ name: 'judul', type: 'text', label: 'Judul', public: true }, { name: 'kategori', type: 'relation', label: 'Kategori', target: 'rubrik', onDelete, public: true }],
  })

  it('checks targets, hides unpublished targets from public data, and restricts deletion', async () => {
    await activate(kategori)
    await activate(artikel('restrict'))
    const berita = await created('rubrik', { slug: 'berita', data: { nama: 'Berita' } })
    expect(await fieldsOf(await create('tulisan', { data: { judul: 'X', kategori: 999 } }))).toEqual({ kategori: 'Kategori yang dipilih tidak ada.' })
    const post = await ok(await action(await created('tulisan', { slug: 'satu', data: { judul: 'Satu', kategori: berita.id } }), 'publish'))
    expect((await published('tulisan', 'satu'))!.data).toEqual({ judul: 'Satu' })
    await ok(await action(berita, 'publish'))
    expect((await published('tulisan', 'satu'))!.data).toEqual({ judul: 'Satu', kategori: berita.id })

    const response = await remove(await get(berita.id))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ blocked: { children: [], references: [{ entry: post.id, type: 'tulisan', field: 'kategori' }] } })
    expect((await get(post.id)).revision).toBe(1)
  })

  it('clears references in new draft and published revisions, keeping history', async () => {
    await activate(kategori)
    await activate(artikel('clear'))
    const berita = await created('rubrik', { slug: 'berita', data: { nama: 'Berita' } })
    const opini = await created('rubrik', { slug: 'opini', data: { nama: 'Opini' } })
    const same = await ok(await action(await created('tulisan', { slug: 'sama', data: { judul: 'Sama', kategori: berita.id } }), 'publish'))
    const live = await ok(await action(await created('tulisan', { slug: 'beda', data: { judul: 'Beda', kategori: berita.id } }), 'publish'))
    const changed = await ok(await save(live, { slug: 'beda', data: { judul: 'Beda baru', kategori: opini.id } }))
    const other = await created('tulisan', { slug: 'lain', data: { judul: 'Lain', kategori: opini.id } })

    expect(await (await remove(berita)).json()).toEqual({ deleted: true, cleared: [same.id, live.id] })
    expect(await get(same.id)).toMatchObject({ revision: 2, publishedRevision: 2, draft: { action: 'clear', data: { judul: 'Sama' } } })
    expect(await get(live.id)).toMatchObject({
      revision: 4, publishedRevision: 3,
      published: { action: 'clear', data: { judul: 'Beda' } },
      draft: { action: 'clear', data: { judul: 'Beda baru', kategori: opini.id } },
    })
    expect((await get(changed.id)).history.map(revision => revision.action)).toEqual(['clear', 'clear', 'save', 'save'])
    expect((await get(other.id)).revision).toBe(1)
  })
})

describe('content type dry run against entries', () => {
  it('reports removed, retyped, newly required, and narrowed fields as conflicts, and refuses activation', async () => {
    await activate(produk)
    const a = await ok(await action(await created('produk', { slug: 'a', data: { nama: 'A', harga: 5, catatan: 'x' } }), 'publish'))
    await created('produk', { slug: 'b', data: { nama: 'B', ukuran: '1 kg' } })
    const next = {
      ...produk,
      fields: [
        { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 80 },
        { name: 'harga', type: 'text', label: 'Harga', public: true },
        { name: 'ukuran', type: 'select', label: 'Ukuran', options: ['250 g'], required: true },
        { name: 'foto', type: 'image', label: 'Foto' },
      ],
    }
    const { dryRun } = await (await api('types/dry-run', 'POST', next)).json<{ dryRun: DryRun }>()
    expect(dryRun.conflicts).toEqual([
      { field: 'catatan', message: 'Field “Catatan internal” dihapus, padahal 1 entri masih punya nilai. Ini perlu migrasi.', entries: [a.id] },
      { field: 'harga', message: 'Jenis field “Harga” berubah, padahal 1 entri punya nilai. Ini perlu migrasi.', entries: [a.id] },
      { field: 'ukuran', message: '2 entri tidak cocok dengan aturan baru field “Ukuran”. Contoh: Ukuran wajib diisi.', entries: [a.id, a.id + 1] },
    ])
    const response = await api('types', 'POST', { definition: next, expectedSchemaVersion: 1 })
    expect(response.status).toBe(409)
    expect((await (await api('types/produk')).json<{ schemaVersion: number }>()).schemaVersion).toBe(1)

    // Removing an empty field and loosening a rule are compatible.
    const looser = { ...produk, fields: produk.fields.filter(field => field.name !== 'foto').map(field => field.name === 'harga' ? { ...field, min: -10 } : field) }
    expect((await (await api('types/dry-run', 'POST', looser)).json<{ dryRun: DryRun }>()).dryRun.conflicts).toEqual([])
  })

  it('refuses to turn hierarchical off while entries have parents', async () => {
    await activate(halaman)
    const root = await created('dokumen', { slug: 'a', data: { judul: 'A' } })
    const child = await created('dokumen', { slug: 'b', parent: root.id, data: { judul: 'B' } })
    const { dryRun } = await (await api('types/dry-run', 'POST', { ...halaman, hierarchical: false })).json<{ dryRun: DryRun }>()
    expect(dryRun.conflicts).toEqual([{ message: '1 entri punya induk, jadi hierarchical tidak bisa dimatikan.', entries: [child.id] }])
  })
})
