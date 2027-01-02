// Automatic migrations of the type form (SPEC §7.6, step 9.3): the summary names what disappears and what converts, for
// the draft and the published version, asks only for what cannot be converted, and saves everything in one write.
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ContentType, Definition, Field } from '@/features/cms/content-types/contract'
import type { TypeInfo, TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import { MIGRATION_LIMITS, type Migration, type MigrationSummary } from '@/features/cms/migrations/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const preview = async (definition: unknown, schemaVersion: number) => json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion }))
const save = (definition: unknown, schemaVersion: number, token: string, values?: unknown) =>
  api('type-editor', 'POST', { definition, schemaVersion, token, ...(values ? { values } : {}) })

const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'harga', type: 'text', label: 'Harga', public: true },
    { name: 'kode', type: 'text', label: 'Kode' },
  ],
}
const harga: Field = { name: 'harga', type: 'integer', label: 'Harga', public: true, format: 'rupiah' }
const next: Definition = { ...produk, fields: [produk.fields[0]!, harga] }

async function setup() {
  const plan = await preview(produk, 0)
  await json(await save(produk, 0, plan.token), 201)
  const entry = async (slug: string, data: Record<string, unknown>, publish = true) => {
    const created = await json<Entry>(await api('types/produk/entries', 'POST', { slug, parent: null, data }), 201)
    return publish ? json<Entry>(await api(`entries/${created.id}/publish`, 'POST', { expectedRevision: created.revision })) : created
  }
  const toraja = await entry('toraja', { nama: 'Toraja', harga: 'Rp 85.000', kode: 'T-1' })
  const gayo = await entry('gayo', { nama: 'Gayo', harga: 'hubungi kami' })
  // Published at 90.000, with a later draft that does not convert.
  const published = await entry('kintamani', { nama: 'Kintamani', harga: '90.000', kode: 'K-1' })
  const kintamani = await json<Entry>(await api(`entries/${published.id}`, 'PUT', { expectedRevision: published.revision, slug: 'kintamani', parent: null, data: { nama: 'Kintamani', harga: 'naik bulan depan' } }))
  return { toraja, gayo, kintamani }
}
const read = async (id: number) => json<Entry>(await api(`entries/${id}`))
const rowsOf = (plan: TypePlan, start: string) => plan.lines.find(line => line.text.startsWith(start))?.rows?.map(row => [row.title, row.from, row.to, row.which ?? 'both'])

describe('the summary', () => {
  it('names what disappears and what converts, and asks only for the rest', async () => {
    const { gayo, kintamani } = await setup()
    const plan = await preview(next, 1)
    expect(plan.blocked).toEqual([])
    expect(rowsOf(plan, 'Isian “Kode” dihapus. Isinya hilang dari 2 produk')).toEqual([
      ['Toraja', '“T-1”', '', 'both'], ['Kintamani', '“K-1”', '', 'published'],
    ])
    expect(rowsOf(plan, 'Diubah otomatis')).toEqual([
      ['Toraja', '“Rp 85.000”', 'Rp 85.000', 'both'], ['Kintamani', '“90.000”', 'Rp 90.000', 'published'],
    ])
    expect(plan.questions.map(question => [question.entry, question.which, question.field, question.raw])).toEqual([
      [gayo.id, 'both', 'harga', '“hubungi kami”'], [kintamani.id, 'draft', 'harga', '“naik bulan depan”'],
    ])
    expect(plan.questions[0]!.problem).not.toMatch(/values|field/)
    expect(plan.lines.map(line => line.text)).toContain('3 produk yang sudah ada ikut disesuaikan. Yang terbit tetap terbit.')
    // Nothing was written.
    expect((await read(gayo.id)).draft.data.harga).toBe('hubungi kami')
  })

  it('takes answers only for what it asked', async () => {
    const { toraja, gayo } = await setup()
    const plan = await preview(next, 1)
    const asked = { [gayo.id]: { both: { harga: '' } }, [plan.questions[1]!.entry]: { draft: { harga: '' } } }
    const extras = [
      // Another field of an entry with a question, an entry without one, and the other version of an entry.
      { [gayo.id]: { both: { harga: '', nama: 'Diganti' } } },
      { [toraja.id]: { both: { harga: 1 } } },
      { [plan.questions[1]!.entry]: { draft: { harga: '' }, published: { harga: 1 } } },
    ]
    for (const extra of extras) {
      const refused = await json<{ error: string }>(await save(next, 1, plan.token, { ...asked, ...extra }), 409)
      expect(refused.error, JSON.stringify(extra)).toContain('tidak ditanyakan')
    }
    expect((await read(toraja.id)).draft.data.harga).toBe('Rp 85.000')
    expect((await read(gayo.id)).draft.data).toMatchObject({ nama: 'Gayo', harga: 'hubungi kami' })
    await json(await save(next, 1, plan.token, asked))
  })

  it('does not save while a question is open, then saves definition and entries together', async () => {
    const { toraja, gayo, kintamani } = await setup()
    const plan = await preview(next, 1)
    const open = await json<{ error: string }>(await save(next, 1, plan.token), 409)
    expect(open.error).toContain('belum dijawab')
    const values = { [gayo.id]: { both: { harga: '' } }, [kintamani.id]: { draft: { harga: 'mahal' } } }
    expect((await save(next, 1, plan.token, values)).status).toBe(409)
    expect((await json<TypeInfo>(await api('type-editor/produk'))).schemaVersion).toBe(1)
    expect((await read(toraja.id)).draft.data.harga).toBe('Rp 85.000')

    const saved = await json<ContentType>(await save(next, 1, plan.token, { ...values, [kintamani.id]: { draft: { harga: 95000 } } }))
    expect(saved.schemaVersion).toBe(2)
    expect((await read(toraja.id)).published!.data).toEqual({ nama: 'Toraja', harga: 85000 })
    expect((await read(gayo.id)).published!.data).toEqual({ nama: 'Gayo' })
    const after = await read(kintamani.id)
    expect([after.published!.data.harga, after.draft.data.harga, after.status]).toEqual([90000, 95000, 'changed'])
    // The change is recorded like any migration.
    const [migration] = await json<MigrationSummary[]>(await api('migrations'))
    expect(migration).toMatchObject({ type: 'produk', status: 'activated', activatedSchemaVersion: 2 })
    expect((await json<Migration>(await api(`migrations/${migration!.id}`))).document).toMatchObject({ operations: expect.arrayContaining([{ op: 'remove', field: 'kode' }]) })
  })

  it('is out of date once an entry changed', async () => {
    const { toraja, gayo, kintamani } = await setup()
    const plan = await preview(next, 1)
    await json(await api(`entries/${toraja.id}`, 'PUT', { expectedRevision: toraja.revision, slug: 'toraja', parent: null, data: { nama: 'Toraja', harga: 'Rp 88.000' } }))
    const values = { [gayo.id]: { both: { harga: '' } }, [kintamani.id]: { draft: { harga: '' } } }
    expect((await json<{ error: string }>(await save(next, 1, plan.token, values), 409)).error).toContain('berubah sejak ringkasan')
  })
})

describe('other changes that touch entries', () => {
  it('asks for a newly required value unless the field has a starting value', async () => {
    const { toraja } = await setup()
    const required: Definition = { ...produk, fields: [...produk.fields, { name: 'asal', type: 'text', label: 'Asal', required: true }] }
    const asked = await preview(required, 1)
    expect(asked.questions.map(question => question.field)).toEqual(['asal', 'asal', 'asal', 'asal'])
    const filled: Definition = { ...produk, fields: [...produk.fields, { name: 'asal', type: 'text', label: 'Asal', required: true, default: 'Lokal' }] }
    const plan = await preview(filled, 1)
    expect(plan.questions).toEqual([])
    await json(await save(filled, 1, plan.token))
    expect((await read(toraja.id)).published!.data.asal).toBe('Lokal')
  })

  it('asks about a choice that is gone', async () => {
    await setup()
    const chosen: Definition = { ...produk, fields: [...produk.fields, { name: 'ukuran', type: 'select', label: 'Ukuran', options: ['Kecil', 'Besar'] }] }
    await json(await save(chosen, 1, (await preview(chosen, 1)).token))
    const id = (await json<{ items: { id: number; slug: string }[] }>(await api('types/produk/entries'))).items.find(entry => entry.slug === 'gayo')!.id
    const gayo = await read(id)
    await json(await api(`entries/${id}`, 'PUT', { expectedRevision: gayo.revision, slug: 'gayo', parent: null, data: { ...gayo.draft.data, ukuran: 'Kecil' } }))
    const narrowed: Definition = { ...produk, fields: [...produk.fields, { name: 'ukuran', type: 'select', label: 'Ukuran', options: ['Besar'] }] }
    const plan = await preview(narrowed, 2)
    expect(plan.questions).toMatchObject([{ entry: id, which: 'draft', field: 'ukuran', raw: '“Kecil”' }])
  })

  it('changes an unreadable kind only while nothing is filled', async () => {
    await setup()
    const picture = (name: string): Definition => ({ ...produk, fields: produk.fields.map(field => field.name === name ? { name, type: 'image', label: field.label } : field) })
    expect((await preview(picture('harga'), 1)).blocked.join()).toContain('“Harga” tidak bisa diubah menjadi gambar karena sudah ada isinya')
    const empty: Definition = { ...produk, fields: [...produk.fields, { name: 'foto', type: 'text', label: 'Foto' }] }
    await json(await save(empty, 1, (await preview(empty, 1)).token))
    const changed: Definition = { ...produk, fields: [...produk.fields, { name: 'foto', type: 'image', label: 'Foto' }] }
    const plan = await preview(changed, 2)
    expect([plan.blocked, plan.questions]).toEqual([[], []])
    await json(await save(changed, 2, plan.token))
  })
})

describe('the limits of one save', () => {
  const long: Definition = { ...produk, fields: [...produk.fields, { name: 'isi', type: 'markdown', label: 'Isi', maxLength: 100_000 }] }
  /** `count` entries written straight into the tables, each with `text` in "isi". */
  const seed = (count: number, text: string) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
    const now = new Date().toISOString()
    for (let i = 0; i < count; i++) {
      const { id } = state.storage.sql.exec<{ id: number }>(
        `INSERT INTO cms_entries (type_id, revision, slug, created_at, updated_at) VALUES ('produk', 1, ?, ?, ?) RETURNING id`, `s-${i}`, now, now).one()
      state.storage.sql.exec(`INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, data, action, created_at) VALUES (?, 1, 1, ?, ?, 'save', ?)`,
        id, `s-${i}`, JSON.stringify({ nama: `Isi ${i}`, isi: text }), now)
    }
  })
  const without: Definition = { ...long, fields: long.fields.slice(0, 3) }

  it.each([
    ['too many entries', MIGRATION_LIMITS.entries + 1, 'K', 'paling banyak 1.000'],
    ['too much text', 90, 'x'.repeat(100_000), 'terlalu besar'],
  ])('says before saving that there are %s', async (_, count, text, message) => {
    await json(await save(long, 0, (await preview(long, 0)).token), 201)
    await seed(count, text)
    expect((await json<TypeInfo>(await api('type-editor/produk'))).large).toBe(true)
    const plan = await preview(without, 1)
    expect(plan.blocked.join()).toContain(message)
    expect((await save(without, 1, plan.token)).status).toBe(409)
    // Changes that rewrite nothing still save.
    const renamed: Definition = { ...long, label: 'Barang' }
    await json(await save(renamed, 1, (await preview(renamed, 1)).token))
  }, 20_000)
})

describe('an old revision', () => {
  it('can be restored: what no longer fits is left out and named', async () => {
    const { toraja } = await setup()
    await json(await save(next, 1, (await preview(next, 1)).token, await answers()))
    const now = await read(toraja.id)
    const old = now.history.at(-1)!.revision
    const restored = await json<Entry & { leftOut: string[] }>(await api(`entries/${toraja.id}/restore`, 'POST', { expectedRevision: now.revision, revision: old }))
    expect(restored.draft.data).toEqual({ nama: 'Toraja' })
    expect(restored.leftOut).toEqual(['Harga', 'Kode'])
  })
})

/** Empties whatever the current summary asks about. */
async function answers() {
  const plan = await preview(next, 1)
  const values: Record<number, Record<string, Record<string, string>>> = {}
  for (const question of plan.questions) ((values[question.entry] ??= {})[question.which] ??= {})[question.field] = ''
  return values
}
