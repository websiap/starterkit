// Nested fields (SPEC §7.4, PLAN 10.2): groups, repeating rows, and galleries follow the rules of top-level fields.
// Definitions come in through JSON; errors name the row; a private sub-field, or a picture that only a draft or a
// private sub-field holds, never reaches a visitor (CMS-22).
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, DefinitionError, DryRun, Field } from '@/features/cms/content-types/contract'
import type { TypePlan } from '@/features/cms/content-types/form'
import type { Entry, FieldErrors } from '@/features/cms/entries/contract'
import type { MediaItem } from '@/features/cms/media/contract'
import { clearPageCache } from '@/features/cms/pages/cache'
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
const html = async (path: string) => { clearPageCache(); return (await call(path)).text() }

const text = (name: string, label: string, extra: object = {}) => ({ name, type: 'text', label, public: true, ...extra }) as Field
const merek: Definition = { formatVersion: 1, id: 'merek', label: 'Merek', titleField: 'nama', fields: [text('nama', 'Nama')] }
const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    text('nama', 'Nama', { required: true }),
    { name: 'foto_lain', type: 'gallery', label: 'Foto lainnya', public: true },
    { name: 'ukuran', type: 'group', label: 'Ukuran', public: true, fields: [
      { name: 'lebar', type: 'integer', label: 'Lebar', required: true, public: true },
      { name: 'catatan', type: 'text', label: 'Catatan gudang' },
    ] },
    { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [
      text('ukuran', 'Ukuran', { required: true }),
      { name: 'harga', type: 'integer', label: 'Harga', public: true, min: 0 },
      { name: 'foto', type: 'image', label: 'Foto varian', public: true },
      { name: 'nota', type: 'image', label: 'Nota beli' },
      { name: 'asal', type: 'text', label: 'Asal pemasok' },
      { name: 'pemasok', type: 'relation', label: 'Pemasok', target: 'merek', onDelete: 'restrict' },
      { name: 'mitra', type: 'relation', label: 'Mitra', target: 'merek', onDelete: 'clear', public: true },
    ] },
  ],
}

const dryRun = async (definition: unknown) => api('types/dry-run', 'POST', definition)
async function activate(definition: object) {
  const { dryRun: report } = await json<{ dryRun: DryRun }>(await dryRun(definition))
  const response = await api('types', 'POST', { definition, expectedSchemaVersion: report.baseVersion })
  expect(response.ok, await response.clone().text()).toBe(true)
}
const errorsOf = async (definition: unknown) => (await json<{ errors: DefinitionError[] }>(await dryRun(definition), 400)).errors.map(e => [e.path, e.message])

async function setup(definition: Definition = produk) {
  await activate(merek)
  await activate(definition)
}
/** The same types with pages at /katalog, made by the type form's save. */
async function withPages(definition: Definition = produk) {
  await activate(merek)
  const body = { definition, schemaVersion: 0, pages: { address: 'katalog' } }
  const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', body))
  await json(await api('type-editor', 'POST', { ...body, token: plan.token }), 201)
}

const post = (type: string, data: Record<string, unknown>, slug = '') => api(`types/${type}/entries`, 'POST', { slug, parent: null, data })
const create = async (type: string, data: Record<string, unknown>, slug = '') => json<Entry>(await post(type, data, slug), 201)
const refused = async (data: Record<string, unknown>) => (await json<{ fields: FieldErrors }>(await post('produk', data, 'x'), 400)).fields
const save = async (entry: Entry, data: Record<string, unknown>) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: entry.draft.slug, parent: null, data }))
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const read = async (id: number) => json<Entry>(await api(`entries/${id}`))

describe('a definition with nested fields', () => {
  it('is stored with its sub-fields and exported again as it is', async () => {
    await setup()
    const exported = await json<Definition>(await api('types/produk/export'))
    expect(exported).toEqual(produk)
  })

  it('refuses more than three containers, more than 20 sub-fields, and what a sub-field cannot have', async () => {
    const group = (name: string, fields: unknown[]) => ({ name, type: 'group', label: name, fields })
    const leaf = { name: 'isi', type: 'text', label: 'Isi' }
    const type = (field: unknown) => ({ formatVersion: 1, id: 'dalam', label: 'Dalam', titleField: 'nama', fields: [text('nama', 'Nama'), field] })
    await activate(type(group('a', [group('b', [group('c', [leaf])])])))
    expect(await errorsOf(type(group('a', [group('b', [group('c', [group('d', [leaf])])])])))).toEqual([
      ['fields[1].fields[0].fields[0].fields[0].type', 'Kelompok dan daftar berbaris paling dalam 3 tingkat.'],
    ])
    const many = Array.from({ length: 21 }, (_, i) => ({ name: `f${i}`, type: 'text', label: `F${i}` }))
    expect(await errorsOf(type(group('a', many)))).toEqual([['fields[1].fields', 'fields berisi 1 sampai 20 field.']])
    expect(await errorsOf(type(group('a', [])))).toEqual([['fields[1].fields', 'fields berisi 1 sampai 20 field.']])
    expect(await errorsOf(type(group('a', [leaf, leaf])))).toEqual([['fields[1].fields[1].name', 'Nama field “isi” dipakai lebih dari sekali.']])
    expect(await errorsOf(type(group('a', [{ name: 'ya', type: 'boolean', label: 'Ya' }, { ...leaf, showIf: { field: 'ya', value: true } }])))).toEqual([
      ['fields[1].fields[1].showIf', 'Field di dalam kelompok atau baris tidak bisa bersyarat.'],
    ])
    expect(await errorsOf(type(group('a', [{ ...leaf, type: 'gallery', maxLength: 3 }])))).toEqual([['fields[1].fields[0].maxLength', 'Field gallery tidak menerima “maxLength”.']])
    expect(await errorsOf(type({ name: 'r', type: 'repeater', label: 'R', singular: '', fields: [leaf] }))).toMatchObject([['fields[1].singular', /Label wajib/]])
    // A relation inside rows names a type that exists.
    expect(await errorsOf(type({ name: 'r', type: 'repeater', label: 'R', fields: [{ name: 'x', type: 'relation', label: 'X', target: 'tidak-ada' }] }))).toEqual([
      ['fields[1].fields[0].target', 'Tipe “tidak-ada” tidak ada.'],
    ])
  })

  it('keeps a type that a relation inside rows takes from', async () => {
    await setup()
    const response = await api('type-editor/merek', 'DELETE')
    expect(response.status).toBe(409)
    expect(await response.text()).toContain('Produk')
  })
})

describe('the values of nested fields', () => {
  it('are stored as typed, with empty values left out', async () => {
    await setup()
    const foto = await media()
    const entry = await create('produk', {
      nama: 'Gayo', foto_lain: [foto, foto], ukuran: { lebar: 10, catatan: '' },
      varian: [{ ukuran: '200 gram', harga: 85000, asal: '' }, { ukuran: '1 kg', harga: null }],
    })
    expect(entry.draft.data).toEqual({ nama: 'Gayo', foto_lain: [foto, foto], ukuran: { lebar: 10 }, varian: [{ ukuran: '200 gram', harga: 85000 }, { ukuran: '1 kg' }] })
    const bare = await create('produk', { nama: 'Kosong', foto_lain: [], ukuran: { lebar: '', catatan: '' }, varian: [] }, 'kosong')
    expect(bare.draft.data).toEqual({ nama: 'Kosong' })
  })

  it('are refused with the row that is wrong', async () => {
    await setup()
    expect(await refused({
      nama: 'A', ukuran: { catatan: 'rak 2' }, foto_lain: [999, 'x'],
      varian: [{ ukuran: 'ok' }, { harga: -1, warna: 'merah' }, 'bukan baris'],
    })).toEqual({
      'ukuran.lebar': 'Ukuran: Lebar wajib diisi.',
      'foto_lain.1': 'Foto lainnya: gambar 2 harus ID media.',
      'varian.1.warna': 'Ada isian yang sudah tidak dipakai di Produk. Muat ulang halaman ini, lalu coba lagi.',
      'varian.1.ukuran': 'Varian 2: Ukuran wajib diisi.',
      'varian.1.harga': 'Varian 2: Harga paling kecil 0.',
      'varian.2': 'Varian 3: baris harus berupa isian.',
    })
    // What the database knows: pictures and entries that are not there, named by row.
    expect(await refused({ nama: 'A', foto_lain: [999], varian: [{ ukuran: 'ok', foto: 998 }, { ukuran: 'ok', pemasok: 997 }] })).toEqual({
      'foto_lain.0': 'Foto lainnya: gambar 1 sudah tidak ada di pustaka media.',
      'varian.0.foto': 'Varian 1: Foto varian sudah tidak ada di pustaka media.',
      'varian.1.pemasok': 'Varian 2: Pemasok yang dipilih tidak ada.',
    })
    expect(await refused({ nama: 'A', varian: {} })).toEqual({ varian: 'Varian harus berupa daftar baris.' })
    expect(await refused({ nama: 'A', ukuran: [1] })).toEqual({ ukuran: 'Ukuran harus berupa kelompok isian.' })
    expect(await refused({ nama: 'A', foto_lain: 5 })).toEqual({ foto_lain: 'Foto lainnya harus berupa daftar gambar.' })
  })

  it('are refused past 100 rows and past 256 KB', async () => {
    const big: Definition = { ...merek, id: 'besar', label: 'Besar', fields: [text('nama', 'Nama'), { name: 'baris', type: 'repeater', label: 'Baris', singular: 'butir', fields: [
      { name: 'isi', type: 'textarea', label: 'Isi', maxLength: 20_000 },
    ] }, { name: 'foto', type: 'gallery', label: 'Foto' }] }
    await activate(big)
    const rows = (count: number, size: number) => Array.from({ length: count }, () => ({ isi: 'x'.repeat(size) }))
    const errors = async (data: object) => (await json<{ fields: FieldErrors }>(await post('besar', { nama: 'A', ...data }, 'a'), 400)).fields
    expect(await errors({ baris: rows(101, 1) })).toEqual({ baris: 'Baris paling banyak 100 baris (sekarang 101).' })
    expect(await errors({ foto: Array(101).fill(1) })).toEqual({ foto: 'Foto paling banyak 100 gambar (sekarang 101).' })
    expect(await errors({ baris: rows(14, 20_000) })).toEqual({ data: 'Isi konten ini melebihi 256 KB.' })
    await create('besar', { nama: 'A', baris: rows(100, 2_000) }, 'a')
  })

  it('require a group only as a whole, and a row list only as a list', async () => {
    await activate({ ...merek, id: 'wajib', label: 'Wajib', fields: [
      text('nama', 'Nama'),
      { name: 'kontak', type: 'group', label: 'Kontak', required: true, fields: [{ name: 'telepon', type: 'text', label: 'Telepon' }] },
      { name: 'jam', type: 'repeater', label: 'Jam buka', singular: 'hari', required: true, fields: [{ name: 'hari', type: 'text', label: 'Hari' }] },
    ] })
    const errors = async (data: object) => (await json<{ fields: FieldErrors }>(await post('wajib', { nama: 'A', ...data }, 'a'), 400)).fields
    expect(await errors({})).toEqual({ kontak: 'Kontak wajib diisi.', jam: 'Jam buka: tambahkan paling sedikit satu hari.' })
    expect(await errors({ kontak: { telepon: '' }, jam: [] })).toEqual({ kontak: 'Kontak wajib diisi.', jam: 'Jam buka: tambahkan paling sedikit satu hari.' })
  })
})

describe('pictures and entries that nested values use', () => {
  it('are public only through public sub-fields of a published revision', async () => {
    await setup()
    const [gallery, row, private_, draftOnly] = [await media(), await media(), await media(), await media()]
    let entry = await create('produk', { nama: 'Gayo', foto_lain: [gallery], varian: [{ ukuran: 'a', foto: row, nota: private_ }] })
    for (const id of [gallery, row, private_]) expect(await publicStatus(id)).toBe(404)
    entry = await publish(entry)
    entry = await save(entry, { ...entry.draft.data, varian: [{ ukuran: 'a', foto: row, nota: private_ }, { ukuran: 'b', foto: draftOnly }] })
    expect(await Promise.all([gallery, row, private_, draftOnly].map(publicStatus))).toEqual([200, 200, 404, 404])

    // None of them can be deleted, and the message names where it is used.
    for (const [id, place] of [[gallery, 'Foto lainnya'], [private_, 'Varian › Nota beli'], [draftOnly, 'Varian › Foto varian']] as const) {
      const response = await api(`media/${id}`, 'DELETE')
      expect(response.status).toBe(409)
      expect((await response.json<{ error: string }>()).error).toContain(`Produk “Gayo” (${place})`)
    }
    // Making the sub-field private takes the picture off the site.
    const [nama, foto_lain, ukuran, varian] = produk.fields
    await activate({ ...produk, fields: [nama!, foto_lain!, ukuran!, { ...varian!, fields: (varian as Extract<Field, { type: 'repeater' }>).fields.map(f => f.name === 'foto' ? { ...f, public: false } : f) }] })
    expect(await publicStatus(row)).toBe(404)
    await activate(produk)
    expect(await publicStatus(row)).toBe(200)
    // And so does making the whole list private.
    await activate({ ...produk, fields: [nama!, foto_lain!, ukuran!, { ...varian!, public: false }] })
    expect(await publicStatus(row)).toBe(404)
    expect(await publicStatus(gallery)).toBe(200)
  })

  it('keeps a target a row points to, or clears it from the rows', async () => {
    await setup()
    const a = await create('merek', { nama: 'Alfa' })
    const b = await create('merek', { nama: 'Beta' })
    let entry = await publish(await create('produk', { nama: 'Gayo', varian: [{ ukuran: '1', mitra: a.id }, { ukuran: '2', mitra: b.id }] }))
    entry = await save(entry, { nama: 'Gayo', varian: [{ ukuran: '1', pemasok: b.id, mitra: a.id }, { ukuran: '2', mitra: a.id }] })

    const blocked = await api(`entries/${b.id}?expectedRevision=${b.revision}`, 'DELETE')
    expect(blocked.status).toBe(409)
    expect((await blocked.json<{ error: string }>()).error).toContain('Produk “Gayo” (Varian › Pemasok)')

    await json(await api(`entries/${a.id}?expectedRevision=${a.revision}`, 'DELETE'))
    const after = await read(entry.id)
    expect(after.draft.data.varian).toEqual([{ ukuran: '1', pemasok: b.id }, { ukuran: '2' }])
    expect(after.published!.data.varian).toEqual([{ ukuran: '1' }, { ukuran: '2', mitra: b.id }])
  })

  it('never describes or illustrates a page with a private or draft value', async () => {
    const definition: Definition = { ...produk, fields: [produk.fields[0]!,
      { name: 'rahasia', type: 'group', label: 'Gudang', fields: [
        { name: 'teks', type: 'text', label: 'Teks gudang', public: true },
        { name: 'foto', type: 'image', label: 'Foto gudang', public: true },
      ] },
      { name: 'bagian', type: 'repeater', label: 'Bagian', public: true, fields: [
        { name: 'modal', type: 'text', label: 'Modal' },
        { name: 'bukti', type: 'image', label: 'Bukti' },
        text('judul', 'Judul bagian'),
        { name: 'foto', type: 'image', label: 'Foto bagian', public: true },
      ] },
    ] }
    await withPages(definition)
    const [secret, shown] = [await media(), await media()]
    const entry = await publish(await create('produk', {
      nama: 'Gayo', rahasia: { teks: 'TEKS-GUDANG', foto: secret },
      bagian: [{ modal: 'TEKS-MODAL', bukti: secret }, { judul: 'Bagian terbuka', foto: shown }],
    }))
    await save(entry, { ...entry.draft.data, bagian: [{ judul: 'TEKS-DRAF' }] })

    const page = await html('/katalog/gayo')
    expect(page).toContain('content="Bagian terbuka"')
    expect(page).toContain(`/media/${shown}`)
    for (const hidden of ['TEKS-GUDANG', 'TEKS-MODAL', 'TEKS-DRAF', `/media/${secret}`]) expect(page).not.toContain(hidden)
    for (const path of ['/katalog', '/sitemap.xml', '/feed.xml']) {
      const body = await html(path)
      for (const hidden of ['TEKS-GUDANG', 'TEKS-MODAL', 'TEKS-DRAF']) expect(body).not.toContain(hidden)
    }
    expect(await publicStatus(secret)).toBe(404)
  })
})
