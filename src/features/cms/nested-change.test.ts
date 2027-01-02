// Nested values through change (PLAN 10.3): schema migrations and the type form change fields inside rows and groups,
// name the entry and the row, ask only for what cannot be converted, and lose nothing silently (CMS-22). Restoring an
// older revision keeps what still fits.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Definition, DryRun, Field } from '@/features/cms/content-types/contract'
import type { TypePlan } from '@/features/cms/content-types/form'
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

type Repeater = Extract<Field, { type: 'repeater' }>
const text = (name: string, label: string, extra: object = {}) => ({ name, type: 'text', label, public: true, ...extra }) as Field
const varian: Repeater = { name: 'varian', type: 'repeater', label: 'Varian', public: true, fields: [
  text('ukuran', 'Ukuran'), text('harga', 'Harga'), { name: 'stok', type: 'integer', label: 'Stok' },
] }
const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [text('nama', 'Nama', { required: true }), { name: 'foto', type: 'image', label: 'Foto', public: true }, varian,
    { name: 'kontak', type: 'group', label: 'Kontak', public: true, fields: [text('telepon', 'Telepon'), text('jam', 'Jam')] }],
}
const withRows = (fields: Field[], definition = produk): Definition => ({ ...definition, fields: definition.fields.map(f => f.name === 'varian' ? { ...varian, fields } : f) })
const [ukuran, harga, stok] = varian.fields as [Field, Field, Field]
const number: Field = { name: 'harga', type: 'integer', label: 'Harga', public: true }

async function activate(definition: object) {
  const { dryRun } = await json<{ dryRun: DryRun }>(await api('types/dry-run', 'POST', definition))
  const response = await api('types', 'POST', { definition, expectedSchemaVersion: dryRun.baseVersion })
  expect(response.ok, await response.clone().text()).toBe(true)
}
const create = async (slug: string, data: Record<string, unknown>) =>
  json<Entry>(await api('types/produk/entries', 'POST', { slug, parent: null, data: { nama: slug, ...data } }), 201)
const save = async (entry: Entry, data: Record<string, unknown>) =>
  json<Entry>(await api(`entries/${entry.id}`, 'PUT', { expectedRevision: entry.revision, slug: entry.draft.slug, parent: null, data }))
const publish = async (entry: Entry) => json<Entry>(await api(`entries/${entry.id}/publish`, 'POST', { expectedRevision: entry.revision }))
const read = async (id: number) => json<Entry>(await api(`entries/${id}`))

/** Gayo: published rows, and a draft whose second row differs. Toraja: one row, never published. */
async function setup() {
  await activate(produk)
  const foto = await media()
  let gayo = await publish(await create('gayo', { foto, varian: [{ ukuran: '200 g', harga: 'Rp 85.000', stok: 12 }, { ukuran: '1 kg', harga: 'hubungi kami' }], kontak: { telepon: '0812' } }))
  gayo = await save(gayo, { ...gayo.draft.data, varian: [{ ukuran: '200 g', harga: 'Rp 85.000', stok: 12 }, { ukuran: '1 kg', harga: '350.000', stok: 4 }] })
  const toraja = await create('toraja', { varian: [{ ukuran: '200 g', harga: '92000' }] })
  return { gayo, toraja, foto }
}

const draftMigration = async (document: object) =>
  json<Migration>(await api('migrations', 'POST', { formatVersion: 1, type: 'produk', baseSchemaVersion: 1, ...document }), 201)
const dryRun = async (migration: Migration) => json<MigrationDryRun>(await api(`migrations/${migration.id}/dry-run`, 'POST'))
const activateMigration = (migration: Migration, token: string, schemaVersion = 1) =>
  api(`migrations/${migration.id}/activate`, 'POST', { revision: migration.revision, expectedSchemaVersion: schemaVersion, token })

describe('a migration of fields inside rows and groups', () => {
  const next: Definition = {
    ...produk,
    fields: [
      produk.fields[0]!,
      { name: 'foto', type: 'gallery', label: 'Foto', public: true },
      { ...varian, fields: [{ ...ukuran, name: 'nama', label: 'Nama' } as Field, number, { name: 'sku', type: 'text', label: 'SKU', required: true }] },
      { name: 'kontak', type: 'group', label: 'Kontak', public: true, fields: [text('telepon', 'Telepon'), { name: 'kode', type: 'text', label: 'Kode', required: true }] },
    ],
  }
  const operations = [
    { op: 'changeType', field: 'foto', to: 'gallery', convert: 'gallery' },
    { op: 'rename', from: 'varian.ukuran', to: 'varian.nama' },
    { op: 'changeType', field: 'varian.harga', to: 'integer', convert: 'digits' },
    { op: 'remove', field: 'varian.stok' },
    { op: 'remove', field: 'kontak.jam' },
    { op: 'require', field: 'varian.sku', default: 'X' },
    { op: 'require', field: 'kontak.kode' },
  ]

  it('converts row by row and asks for the rows and groups it cannot fill', async () => {
    const { gayo, toraja, foto } = await setup()
    const first = await draftMigration({ definition: next, operations })
    const report = await dryRun(first)
    // Row 2 of the published Gayo has no number; the group of Gayo needs a code; Toraja has no group at all.
    expect(report.failures.map(f => [f.entry, f.which, f.field])).toEqual([
      [gayo.id, 'draft', 'kontak.kode'], [gayo.id, 'published', 'varian.1.harga'], [gayo.id, 'published', 'kontak.kode'],
    ])

    const values = { [gayo.id]: { both: { 'kontak.kode': 'G-1' }, published: { 'varian.1.harga': 340000 } } }
    const answered = await draftMigration({ definition: next, operations, values })
    const ready = await dryRun(answered)
    expect(ready.failures).toEqual([])
    const draft = ready.entries.find(e => e.id === gayo.id)!.revisions.find(r => r.which === 'draft')!
    expect(draft.changes).toContainEqual({ field: 'varian.0.harga', before: 'Rp 85.000', after: 85000 })
    expect(draft.changes).toContainEqual({ field: 'varian.0.stok', before: 12, after: null })
    await json(await activateMigration(answered, ready.token))

    const after = await read(gayo.id)
    expect(after.draft.data).toEqual({
      nama: 'gayo', foto: [foto], kontak: { telepon: '0812', kode: 'G-1' },
      varian: [{ nama: '200 g', harga: 85000, sku: 'X' }, { nama: '1 kg', harga: 350000, sku: 'X' }],
    })
    expect(after.published!.data.varian).toEqual([{ nama: '200 g', harga: 85000, sku: 'X' }, { nama: '1 kg', harga: 340000, sku: 'X' }])
    expect(after.status).toBe('changed')
    expect((await read(toraja.id)).draft.data).toEqual({ nama: 'toraja', varian: [{ nama: '200 g', harga: 92000, sku: 'X' }] })
    // The picture, now in a gallery, is still public and still in use.
    expect((await call(`/media/${foto}`)).status).toBe(200)
    expect((await api(`media/${foto}`, 'DELETE')).status).toBe(409)
  })

  it('refuses a difference inside rows that no operation explains, and a move out of them', async () => {
    await setup()
    const refusals = async (document: object) => (await dryRun(await draftMigration(document))).failures.map(f => f.message)
    expect(await refusals({ definition: withRows([ukuran, harga]), operations: [] })).toEqual([
      'definition: Field “varian.stok” tidak ada di definisi baru. Tambahkan operasi rename atau remove.',
    ])
    expect(await refusals({ definition: withRows([ukuran, number, stok]), operations: [] })).toEqual([
      'definition: Jenis field “varian.harga” berubah. Tambahkan operasi changeType dengan konverter.',
    ])
    expect(await refusals({ definition: withRows([ukuran, harga, stok, { name: 'sku', type: 'text', label: 'SKU', required: true }]), operations: [] })).toEqual([
      'definition: Field baru “varian.sku” wajib. Tambahkan operasi require (boleh dengan default).',
    ])
    expect(await refusals({ definition: withRows([harga, stok]), operations: [{ op: 'rename', from: 'varian.ukuran', to: 'ukuran' }] })).toContain(
      'operations[0].to: Isian hanya bisa diganti nama, tidak dipindahkan.')
  })
})

describe('the type form and too many values to answer', () => {
  const numbers = () => withRows([ukuran, number, stok])
  const words = (count: number) => Array.from({ length: count }, (_, i) => ({ ukuran: `u${i}`, harga: 'mahal' }))
  const preview = async (values?: unknown) => {
    const response = await api('type-editor/preview', 'POST', { definition: numbers(), schemaVersion: 1, ...(values ? { values } : {}) })
    const text = await response.clone().text()
    return { plan: await json<TypePlan>(response), size: text.length }
  }

  it('asks at most 100, and refuses the save above that with a short reply', async () => {
    await activate(produk)
    const first = await create('penuh', { varian: words(100) })
    const asked = await preview()
    expect([asked.plan.blocked, asked.plan.questions.length]).toEqual([[], 100])

    await create('satu', { varian: words(1) })
    const refused = await preview()
    expect(refused.plan.blocked).toEqual(['101 nilai di 2 produk tidak bisa diubah otomatis (isian “Varian › Harga”). Paling banyak 100 yang bisa dijawab sekaligus. Perbaiki dulu nilainya di tiap produk, lalu simpan lagi. Atau tambahkan isian baru dan biarkan isian lama apa adanya.'])
    expect(refused.plan.questions).toEqual([])
    expect(refused.size).toBeLessThan(600)

    // The save is refused by the server too, and answering some of them does not get past it.
    const values = { [first.id]: { both: { 'varian.0.harga': 1, 'varian.1.harga': '' } } }
    expect((await preview(values)).plan.blocked).toEqual(refused.plan.blocked)
    for (const sent of [undefined, values]) {
      const response = await api('type-editor', 'POST', { definition: numbers(), schemaVersion: 1, token: (await preview(sent)).plan.token, values: sent })
      expect(response.status).toBe(409)
      expect(await response.text()).toContain('101 nilai di 2 produk')
    }
    expect((await read(first.id)).draft.data.varian).toEqual(words(100))
  })

  it('says what to do when the values are empty ones a newly required field asks for', async () => {
    await activate(produk)
    await create('penuh', { varian: words(100) })
    await create('satu', { varian: words(1) })
    const definition = withRows([ukuran, harga, stok, { name: 'sku', type: 'text', label: 'Kode', public: true, required: true }])
    const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion: 1 }))
    expect(plan.blocked).toEqual(['101 isian kosong di 2 produk harus diisi (isian “Varian › Kode”). Paling banyak 100 yang bisa diisi sekaligus. Simpan dulu tanpa centang “Wajib diisi”, isi nilainya di tiap produk, lalu jadikan wajib.'])
    expect(plan.questions).toEqual([])
  })
})

describe('the type form on fields inside rows', () => {
  it('lists at most 2,000 values of one change and says how many more there are', async () => {
    await activate(produk)
    const rows = Array.from({ length: 100 }, (_, i) => ({ ukuran: `u${i}`, stok: i }))
    for (let i = 0; i < 21; i++) await create(`p${i}`, { varian: rows })
    const plan = await json<TypePlan>(await api('type-editor/preview', 'POST', { definition: withRows([ukuran, harga]), schemaVersion: 1 }))
    const line = plan.lines.find(found => found.rows)!
    expect([line.text, line.rows!.length, line.more]).toEqual(['Isian “Varian › Stok” dihapus. Isinya hilang dari 21 produk:', 2000, 100])
  })

  const preview = async (definition: Definition, values?: unknown) => json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion: 1, ...(values ? { values } : {}) }))
  const commit = (definition: Definition, token: string, values?: unknown) => api('type-editor', 'POST', { definition, schemaVersion: 1, token, values })
  const rowsOf = (plan: TypePlan, start: string) => plan.lines.find(line => line.text.startsWith(start))?.rows?.map(row => [row.title, row.from, row.to, row.which ?? 'both'])

  it('names the entry and the row for what disappears and converts, and asks only for the rest', async () => {
    const { gayo, toraja } = await setup()
    const next = withRows([ukuran, number])
    const plan = await preview(next)
    expect(plan.blocked).toEqual([])
    expect(rowsOf(plan, 'Isian “Varian › Stok” dihapus. Isinya hilang dari 1 produk')).toEqual([
      ['gayo, Varian 1', '12', '', 'published'], ['gayo, Varian 1', '12', '', 'draft'], ['gayo, Varian 2', '4', '', 'draft'],
    ])
    expect(plan.lines.map(l => l.text)).toContain('“Varian › Harga” berubah dari teks pendek menjadi angka.')
    expect(rowsOf(plan, 'Diubah otomatis di “Varian › Harga”')).toEqual([
      ['gayo, Varian 1', '“Rp 85.000”', '85.000', 'published'], ['gayo, Varian 1', '“Rp 85.000”', '85.000', 'draft'],
      ['gayo, Varian 2', '“350.000”', '350.000', 'draft'], ['toraja, Varian 1', '“92000”', '92.000', 'draft'],
    ])
    expect(plan.questions).toEqual([{ entry: gayo.id, which: 'published', field: 'varian.1.harga', title: 'gayo, Varian 2', raw: '“hubungi kami”', problem: '“hubungi kami” bukan angka yang bisa dibaca.' }])
    expect(await (await commit(next, plan.token)).json()).toMatchObject({ questions: [{ field: 'varian.1.harga' }] })

    // An answer to something not asked is refused, and so is a summary made before another edit.
    const unasked = { [gayo.id]: { published: { 'varian.1.harga': 340000 }, draft: { 'varian.0.harga': 1 } } }
    expect((await api('type-editor/preview', 'POST', { definition: next, schemaVersion: 1, values: unasked })).status).toBe(409)
    const answers = { [gayo.id]: { published: { 'varian.1.harga': 340000 } } }
    const stale = await preview(next, answers)
    await save(await read(toraja.id), { nama: 'toraja', varian: [{ ukuran: '250 g', harga: '92000' }] })
    expect((await commit(next, stale.token, answers)).status).toBe(409)
    const fresh = await preview(next, answers)
    await json(await commit(next, fresh.token, answers))

    const after = await read(gayo.id)
    expect(after.draft.data.varian).toEqual([{ ukuran: '200 g', harga: 85000 }, { ukuran: '1 kg', harga: 350000 }])
    expect(after.published!.data.varian).toEqual([{ ukuran: '200 g', harga: 85000 }, { ukuran: '1 kg', harga: 340000 }])
    expect((await read(toraja.id)).draft.data.varian).toEqual([{ ukuran: '250 g', harga: 92000 }])
  })

  it('asks for a new required sub-field only where a row or a group exists', async () => {
    const { gayo, toraja } = await setup()
    const next = withRows([ukuran, harga, stok, { name: 'sku', type: 'text', label: 'SKU', required: true }])
    const plan = await preview(next)
    expect(plan.questions.map(q => [q.entry, q.which, q.field, q.title])).toEqual([
      [gayo.id, 'draft', 'varian.0.sku', 'gayo, Varian 1'], [gayo.id, 'draft', 'varian.1.sku', 'gayo, Varian 2'],
      [gayo.id, 'published', 'varian.0.sku', 'gayo, Varian 1'], [gayo.id, 'published', 'varian.1.sku', 'gayo, Varian 2'],
      [toraja.id, 'draft', 'varian.0.sku', 'toraja, Varian 1'],
    ])
    const group: Definition = { ...produk, fields: produk.fields.map(f => f.name === 'kontak' ? { ...f, fields: [text('telepon', 'Telepon'), text('jam', 'Jam'), { name: 'kode', type: 'text', label: 'Kode', required: true }] } as Field : f) }
    expect((await preview(group)).questions.map(q => [q.entry, q.field, q.title])).toEqual([
      [gayo.id, 'kontak.kode', 'gayo, Kontak'], [gayo.id, 'kontak.kode', 'gayo, Kontak'],
    ])
  })

  it('refuses a kind that cannot read what rows hold, and counts filled sub-fields', async () => {
    await setup()
    const next = withRows([ukuran, harga, { name: 'stok', type: 'date', label: 'Stok' }])
    expect((await preview(next)).blocked).toEqual(['“Varian › Stok” tidak bisa diubah menjadi tanggal karena sudah ada isinya. Hapus isian itu, lalu buat isian baru.'])
    const info = await json<{ filled: Record<string, number> }>(await api('type-editor/produk'))
    expect(info.filled).toMatchObject({ nama: 2, foto: 1, varian: 2, 'varian.ukuran': 2, 'varian.harga': 2, 'varian.stok': 1, kontak: 1, 'kontak.telepon': 1 })
    expect(info.filled['kontak.jam']).toBeUndefined()
  })
})

describe('restoring an older revision', () => {
  it('keeps what still fits in every row and names what does not', async () => {
    await activate(produk)
    let entry = await create('gayo', { varian: [{ ukuran: '200 g', harga: 'murah', stok: 12 }, { ukuran: '1 kg', harga: '90000' }], kontak: { telepon: '0812', jam: '9-5' } })
    entry = await save(entry, { nama: 'gayo' })
    // Stock goes, the price becomes a number, and the group loses its hours.
    const definition: Definition = { ...withRows([ukuran, number]), fields: withRows([ukuran, number]).fields.map(f => f.name === 'kontak' ? { ...f, fields: [text('telepon', 'Telepon')] } as Field : f) }
    const migration = await draftMigration({ definition, operations: [
      { op: 'remove', field: 'varian.stok' }, { op: 'remove', field: 'kontak.jam' }, { op: 'changeType', field: 'varian.harga', to: 'integer', convert: 'digits' },
    ] })
    const report = await dryRun(migration)
    await json(await activateMigration(migration, report.token, 1))
    entry = await read(entry.id)

    const restored = await json<Entry & { leftOut: string[] }>(await api(`entries/${entry.id}/restore`, 'POST', { expectedRevision: entry.revision, revision: 1 }))
    expect(restored.draft.data).toEqual({ nama: 'gayo', varian: [{ ukuran: '200 g' }, { ukuran: '1 kg' }], kontak: { telepon: '0812' } })
    expect(restored.leftOut).toEqual(['Varian 1: Harga', 'Varian 1: Stok', 'Varian 2: Harga', 'Kontak: Jam'])
  })

  it('is refused when a row would miss a required value', async () => {
    await activate(produk)
    let entry = await create('gayo', { varian: [{ harga: '1' }] })
    entry = await save(entry, { nama: 'gayo' })
    await activate(withRows([{ ...ukuran, required: true } as Field, harga, stok]))
    const response = await api(`entries/${entry.id}/restore`, 'POST', { expectedRevision: entry.revision, revision: 1 })
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('Varian 1: Ukuran wajib diisi.')
    expect((await read(entry.id)).revision).toBe(entry.revision)
  })
})
