// The type form's model of groups and rows (PLAN 10.6): what nobody touched comes back as it was, new sub-fields are
// named from their labels without taking over an old name, and the server refuses two of one label.
import { describe, expect, it } from 'vitest'
import { definitionOf, draftErrors, draftOf, newRow, startInside } from '@/features/cms/admin/types/draft'
import type { Definition, DefinitionError, Field } from '@/features/cms/content-types/contract'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const stored: Definition = {
  formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama',
  fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
    { name: 'foto', type: 'gallery', label: 'Foto', public: true },
    { name: 'varian', type: 'repeater', label: 'Varian', singular: 'varian', public: true, fields: [
      { name: 'isi', type: 'text', label: 'Isi', required: true, public: true, maxLength: 80 },
      { name: 'catatan', type: 'markdown', label: 'Catatan' },
      { name: 'paket', type: 'group', label: 'Paket', fields: [{ name: 'ikon', type: 'relation', label: 'Ikon', target: 'produk', onDelete: 'clear' }] },
    ] },
  ],
}
const names = (field: Field) => (field as Extract<Field, { type: 'repeater' }>).fields.map(inner => inner.name)

describe('the draft of a type with groups and rows', () => {
  it('gives an untouched definition back as it was, what only a file can make too', () => {
    expect(definitionOf(draftOf(stored), stored, new Set())).toEqual(stored)
  })

  it('names a new sub-field from its label, never with a name that was removed', () => {
    const draft = draftOf(stored)
    const varian = draft.rows[2]!
    varian.inside = [varian.inside[0]!, { ...newRow('text'), label: 'Catatan' }, { ...newRow('integer'), label: 'Harga jual', rupiah: true, public: true }]
    const definition = definitionOf(draft, stored, new Set())
    expect(names(definition.fields[2]!)).toEqual(['isi', 'catatan_2', 'harga_jual'])
  })

  it('starts a new list with one field and asks for its name and the others', () => {
    const draft = draftOf(null)
    draft.label = 'Paket'
    draft.rows.push({ ...newRow('repeater'), label: 'Hari', inside: startInside('repeater', true) })
    const list = definitionOf(draft, null, new Set()).fields[1]!
    expect(list).toEqual({ name: 'hari', type: 'repeater', label: 'Hari', fields: [{ name: 'nama', type: 'text', label: 'Nama', required: true, public: true }] })
    expect(draftErrors(draft)).toEqual({})

    const inside = draft.rows[1]!.inside
    inside.push({ ...newRow('select'), label: 'Nama' }, { ...newRow('text') })
    expect(Object.values(draftErrors(draft))).toEqual(['Sudah ada isian bernama “Nama” di sini.', 'Tulis minimal satu pilihan.', 'Beri nama isian ini.'])
    draft.rows[1]!.inside = []
    expect(Object.values(draftErrors(draft))).toEqual(['Tambah minimal satu isian di dalamnya.'])
  })

  it('is refused by the server with two sub-fields of one label', async () => {
    const admin = (await bootstrapAdmin()).cookie
    const twice: Definition = { formatVersion: 1, id: 'dua', label: 'Dua', titleField: 'nama', fields: [
      { name: 'nama', type: 'text', label: 'Nama', required: true, public: true },
      { name: 'isi', type: 'group', label: 'Isi', fields: [{ name: 'a', type: 'text', label: 'Sama' }, { name: 'b', type: 'text', label: 'sama' }] },
    ] }
    const response = await call('/api/admin/type-editor/preview', { method: 'POST', body: { definition: twice, schemaVersion: 0 }, cookie: admin })
    expect(response.status).toBe(400)
    expect((await response.json<{ errors: DefinitionError[] }>()).errors).toEqual([{ path: 'fields[1].fields[1].label', message: 'Sudah ada isian bernama “sama”.' }])
  })
})
