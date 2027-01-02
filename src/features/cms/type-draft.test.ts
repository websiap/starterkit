// What the type form holds while it is edited (admin/types/draft.ts): an untouched draft gives the stored definition
// back, so saving it changes nothing, and new fields are named from their labels.
import { describe, expect, it } from 'vitest'
import { BUILTIN_TYPES } from '@/features/cms/builtin'
import { parseDefinition, type Definition } from '@/features/cms/content-types/contract'
import { EXAMPLES } from '@/features/cms/content-types/form'
import { addRow, draftErrors, draftOf, definitionOf } from '@/features/cms/admin/types/draft'

const stored = (definition: Definition) => (parseDefinition(definition) as { definition: Definition }).definition
const examples: Definition[] = EXAMPLES.map(example => ({ formatVersion: 1, id: example.key, label: example.label, singular: example.singular, titleField: example.fields[0]!.name, fields: example.fields }))
const plain: Definition = { formatVersion: 1, id: 'x', label: 'X', titleField: 'a', hierarchical: false, fields: [
  { name: 'a', type: 'text', label: 'A', required: true, public: false, maxLength: 200 },
  { name: 'b', type: 'select', label: 'B', options: ['1', '2'], default: '2' },
  { name: 'c', type: 'integer', label: 'C', required: false, min: -3, max: 9, default: 0 },
  { name: 'd', type: 'boolean', label: 'D', default: false },
  { name: 'e', type: 'relation', label: 'E', target: 'x', onDelete: 'restrict', showIf: { field: 'd', value: false } },
] }

describe('a draft of a stored type', () => {
  it.each([...BUILTIN_TYPES, ...examples, plain].map(definition => [definition.id, stored(definition)] as const))('gives %s back unchanged', (_, definition) => {
    expect(stored(definitionOf(draftOf(definition), definition, new Set()))).toEqual(definition)
  })
})

describe('new fields', () => {
  it('are named from their labels, never like a field the type has or had', () => {
    const before = stored(plain)
    let draft = draftOf(before)
    draft = { ...draft, rows: draft.rows.filter(row => row.key !== 'b') }
    draft = addRow(addRow(draft, 'text'), 'integer')
    const [first, second] = draft.rows.slice(-2)
    first!.label = 'B'
    second!.label = 'Harga jual'
    second!.rupiah = true
    const next = definitionOf(draft, before, new Set())
    expect(next.fields.slice(-2)).toEqual([
      { name: 'b_2', type: 'text', label: 'B' },
      { name: 'harga_jual', type: 'integer', label: 'Harga jual', format: 'rupiah' },
    ])
  })

  it('get a type ID from the name of a new type', () => {
    const draft = draftOf(null)
    draft.label = 'Produk Kami'
    draft.rows[0]!.label = 'Nama'
    expect(definitionOf(draft, null, new Set(['produk-kami']))).toMatchObject({ id: 'produk-kami-2', titleField: 'nama', fields: [{ name: 'nama', required: true }] })
  })

  it('are checked in the owner’s words before anything is sent', () => {
    const draft = addRow(addRow(draftOf(null), 'select'), 'relation')
    draft.rows[0]!.label = ''
    draft.rows[1]!.label = 'Ukuran'
    draft.rows[2]!.label = 'ukuran'
    expect(draftErrors(draft)).toEqual({
      label: 'Beri nama jenis konten, misalnya Produk.',
      [`${draft.rows[0]!.key}.label`]: 'Beri nama isian ini.',
      [`${draft.rows[1]!.key}.options`]: 'Tulis minimal satu pilihan.',
      [`${draft.rows[2]!.key}.label`]: 'Sudah ada isian bernama “ukuran”.',
      [`${draft.rows[2]!.key}.target`]: 'Pilih dari jenis konten mana.',
    })
  })
})
