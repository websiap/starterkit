// The type form (SPEC §7.6, step 9.2): names from labels, a summary that writes nothing, a save that is refused when
// anything changed since, no saving over, and the limits of the built-in types.
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDefinition, type ContentType, type Definition, type Field } from '@/features/cms/content-types/contract'
import { EXAMPLES, fieldName, typeId, type TypeInfo, type TypePlan } from '@/features/cms/content-types/form'
import type { Entry } from '@/features/cms/entries/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

const api = (path: string, method = 'GET', body?: unknown) => call(`/api/admin/${path}`, { method, body, cookie: admin })
const json = async <T>(response: Response, status = 200) => {
  expect(response.status, await response.clone().text()).toBe(status)
  return response.json<T>()
}
const info = async (id: string) => json<TypeInfo>(await api(`type-editor/${id}`))
const preview = async (definition: unknown, schemaVersion: number) => json<TypePlan>(await api('type-editor/preview', 'POST', { definition, schemaVersion }))
const save = (definition: unknown, schemaVersion: number, token: string) => api('type-editor', 'POST', { definition, schemaVersion, token })
const make = async (definition: unknown, schemaVersion = 0) => {
  const plan = await preview(definition, schemaVersion)
  expect(plan.blocked).toEqual([])
  return json<ContentType>(await save(definition, schemaVersion, plan.token), schemaVersion ? 200 : 201)
}

const produk: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', singular: 'produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'harga', type: 'text', label: 'Harga', public: true },
  ],
}
const entry = async (type: string, slug: string, data: Record<string, unknown>, parent: number | null = null) =>
  json<Entry>(await api(`types/${type}/entries`, 'POST', { slug, parent, data }), 201)
const messages = (plan: TypePlan) => plan.lines.map(line => line.text).join('\n')

describe('names from labels', () => {
  it('are stable words that never collide with a used or reserved name', () => {
    expect(fieldName('Harga (Rp)', new Set())).toBe('harga_rp')
    expect(fieldName('Harga', new Set(['harga', 'harga_2']))).toBe('harga_3')
    expect(fieldName('Status', new Set())).toBe('status_2')
    expect(fieldName('2027', new Set())).toBe('isian_2027')
    expect(fieldName('★', new Set())).toBe('isian')
    expect(typeId('Tim Kami', new Set(['tim-kami']))).toBe('tim-kami-2')
    expect(typeId('New', new Set())).toBe('new-2')
    expect(typeId('x'.repeat(80), new Set()).length).toBeLessThanOrEqual(40)
  })

  it('give every example a valid definition', () => {
    for (const example of EXAMPLES) {
      const definition = { formatVersion: 1, id: example.key, label: example.label, singular: example.singular, titleField: example.fields[0]!.name, fields: example.fields }
      expect(parseDefinition(definition), example.key).toHaveProperty('definition')
    }
  })
})

describe('saving', () => {
  it('summarizes a new type without writing, then makes it', async () => {
    const plan = await preview(produk, 0)
    expect(plan).toMatchObject({ isNew: true, blocked: [], entries: 0 })
    expect(messages(plan)).toContain('Jenis konten baru “Produk” dengan 2 isian.')
    expect((await api('types/produk')).status).toBe(404)

    const made = await json<ContentType>(await save(produk, 0, plan.token), 201)
    expect(made).toMatchObject({ id: 'produk', schemaVersion: 1 })
    expect((await api('types/produk/export')).status).toBe(200)
  })

  it('goes out as a definition file and comes back in', async () => {
    const full = { ...produk, fields: [
      produk.fields[0]!,
      { name: 'dijual', type: 'boolean', label: 'Dijual', public: true },
      { name: 'harga', type: 'integer', label: 'Harga', public: true, format: 'rupiah', help: 'Tanpa titik', showIf: { field: 'dijual', value: true } },
    ] }
    await make(full as Definition)
    const file = await json<Definition>(await api('types/produk/export'))
    expect(file).toMatchObject(full)
    // Importing the file again changes nothing, and it makes the same type under another name.
    expect((await json<ContentType>(await api('types', 'POST', { definition: file, expectedSchemaVersion: 1 }))).schemaVersion).toBe(1)
    const copy = await json<ContentType>(await api('types', 'POST', { definition: { ...file, id: 'salinan', label: 'Salinan' }, expectedSchemaVersion: 0 }), 201)
    expect(copy.definition.fields).toEqual(file.fields)
  })

  it('is refused without the summary’s token, and after anything the summary saw changed', async () => {
    await make(produk)
    const next = { ...produk, fields: [produk.fields[0]!, { ...produk.fields[1]!, label: 'Harga jual' }] }
    const plan = await preview(next, 1)
    expect((await api('type-editor', 'POST', { definition: next, schemaVersion: 1 })).status).toBe(409)
    await entry('produk', 'gayo', { nama: 'Gayo' })
    const stale = await json<{ error: string }>(await save(next, 1, plan.token), 409)
    expect(stale.error).toContain('berubah sejak ringkasan')
    expect((await info('produk')).definition.fields[1]!.label).toBe('Harga')
  })

  it('never saves over somebody else’s change of the same type', async () => {
    await make(produk)
    await make({ ...produk, label: 'Barang' }, 1)
    const mine = { ...produk, label: 'Dagangan' }
    for (const response of [await api('type-editor/preview', 'POST', { definition: mine, schemaVersion: 1 }), await save(mine, 1, 'x')]) {
      expect((await json<{ error: string }>(response, 409)).error).toContain('sudah diubah orang lain')
    }
    expect((await info('produk')).definition.label).toBe('Barang')
  })

  it('renames a label without moving values', async () => {
    await make(produk)
    const saved = await entry('produk', 'gayo', { nama: 'Gayo', harga: 'Rp 85.000' })
    const next = { ...produk, fields: [produk.fields[0]!, { ...produk.fields[1]!, label: 'Harga jual' }] }
    expect(messages(await preview(next, 1))).toContain('“Harga” berganti nama menjadi “Harga jual”. Isinya tidak berpindah.')
    await make(next, 1)
    expect((await json<Entry>(await api(`entries/${saved.id}`))).draft.data).toEqual({ nama: 'Gayo', harga: 'Rp 85.000' })
  })

  it('says in plain words what a change does', async () => {
    await make(produk)
    const next: Definition = { ...produk, label: 'Barang', singular: 'barang', fields: [
      { ...produk.fields[1]!, public: false },
      produk.fields[0]!,
      { name: 'stok', type: 'integer', label: 'Stok', public: true, format: 'rupiah', help: 'Sisa di gudang' },
    ] }
    const text = messages(await preview(next, 1))
    for (const line of ['Nama di menu berubah dari “Produk” menjadi “Barang”.', 'Tombol akan berbunyi “Tambah barang”.', 'Isian baru “Stok” (angka).',
      '“Harga” tidak lagi tampil di situs. Isinya tetap tersimpan.', 'Urutan isian di formulir berubah.']) expect(text).toContain(line)
    expect(text).not.toMatch(/field|skema|schema|template|migrasi/i)
    expect(messages(await preview(produk, 1))).toContain('Tidak ada yang berubah.')
  })

  it('refuses two types or two fields with the same name', async () => {
    const taken = await json<{ errors: { path: string; message: string }[] }>(
      await api('type-editor/preview', 'POST', { definition: { ...produk, label: 'artikel' }, schemaVersion: 0 }), 400)
    expect(taken.errors).toContainEqual({ path: 'label', message: 'Sudah ada jenis konten bernama “artikel”.' })
    const twice = { ...produk, fields: [...produk.fields, { name: 'harga_2', type: 'text', label: 'harga' }] }
    const fields = await json<{ errors: { path: string; message: string }[] }>(await api('type-editor/preview', 'POST', { definition: twice, schemaVersion: 0 }), 400)
    expect(fields.errors).toContainEqual({ path: 'fields[2].label', message: 'Sudah ada isian bernama “harga”.' })
  })

  it('blocks turning off nesting while a page sits under another', async () => {
    const nested = { ...produk, hierarchical: true }
    await make(nested)
    const top = await entry('produk', 'kopi', { nama: 'Kopi' })
    await entry('produk', 'gayo', { nama: 'Gayo' }, top.id)
    const plan = await preview(produk, 1)
    expect(plan.blocked.join()).toContain('1 produk masih berada di bawah halaman lain')
    expect((await save(produk, 1, plan.token)).status).toBe(409)
  })

  it('reports what an editor needs, and is for admins only', async () => {
    await make(produk)
    await entry('produk', 'gayo', { nama: 'Gayo' })
    expect(await info('produk')).toMatchObject({ schemaVersion: 1, builtin: false, locked: [], entries: 1, filled: { nama: 1 } })
    expect((await info('produk')).filled.harga).toBeUndefined()
    const member = await accountSession(admin)
    for (const [path, method] of [['type-editor/produk', 'GET'], ['type-editor/preview', 'POST'], ['type-editor', 'POST']] as const) {
      expect((await call(`/api/admin/${path}`, { method, body: method === 'POST' ? {} : undefined, cookie: member })).status).toBe(403)
    }
    expect((await api('type-editor/nihil')).status).toBe(404)
  })
})

describe('built-in types', () => {
  it('take new fields and new labels only', async () => {
    const { definition, builtin, locked } = await info('artikel')
    expect({ builtin, locked }).toEqual({ builtin: true, locked: ['judul', 'ringkasan', 'isi', 'kategori', 'sampul'] })
    const added: Definition = { ...definition, fields: [...definition.fields.map(field => field.name === 'ringkasan' ? { ...field, label: 'Rangkuman', help: 'Dua kalimat.' } : field), { name: 'sumber', type: 'text', label: 'Sumber' }] }
    await make(added, 1)

    const without = (name: string) => ({ ...added, fields: added.fields.filter(field => field.name !== name) })
    const changed = (name: string, change: Partial<Field>) => ({ ...added, fields: added.fields.map(field => field.name === name ? { ...field, ...change } as Field : field) })
    for (const definition of [without('ringkasan'), changed('ringkasan', { type: 'text' }), changed('ringkasan', { required: true }), changed('ringkasan', { public: false }),
      { ...added, label: 'Berita' }, { ...added, hierarchical: true }, { ...added, titleField: 'sumber' }]) {
      const refused = await json<{ errors: { message: string }[] }>(await api('type-editor/preview', 'POST', { definition, schemaVersion: 2 }), 400)
      expect(refused.errors[0]!.message).toContain('bawaan')
    }
    // A field the owner added is the owner's.
    await make(without('sumber'), 2)
  })
})
