// What the type form holds while it is edited, and the definition it stands for. A stored definition that nobody
// touched comes back as it was, so saving it changes nothing. Pure.
import { isContainer, singularOf, type Definition, type Field, type FieldType } from '@/features/cms/content-types/contract'
import { fieldName, typeId } from '@/features/cms/content-types/form'

export type Row = {
  /** The name of a stored field, or a temporary key for a new one. */
  key: string
  stored: Field | null
  type: FieldType
  label: string
  help: string
  required: boolean
  public: boolean
  /** `source` is the key of another row. */
  showIf: { source: string; value: string | boolean } | null
  /** One option per line. */
  options: string
  target: string
  onDelete: 'restrict' | 'clear'
  rupiah: boolean
  maxLength: string
  min: string
  max: string
  initial: string
  /** What one row of a repeated field is called; empty takes the field's name. */
  noun: string
  /** The fields of a group or a row. */
  inside: Row[]
}
export type Draft = { label: string; singular: string; hierarchical: boolean; titleKey: string; rows: Row[] }

const text = (value: unknown) => value === undefined ? '' : String(value)

function rowOf(field: Field): Row {
  const values = field as Field & { options?: string[]; target?: string; onDelete?: Row['onDelete']; format?: string; maxLength?: number; min?: number; max?: number; default?: unknown }
  return {
    key: field.name, stored: field, type: field.type, label: field.label, help: field.help ?? '',
    required: field.required === true, public: field.public === true,
    showIf: field.showIf ? { source: field.showIf.field, value: field.showIf.value } : null,
    options: (values.options ?? []).join('\n'), target: values.target ?? '', onDelete: values.onDelete ?? 'restrict',
    rupiah: values.format === 'rupiah', maxLength: text(values.maxLength), min: text(values.min), max: text(values.max), initial: text(values.default),
    noun: field.type === 'repeater' ? field.singular ?? '' : '', inside: isContainer(field) ? field.fields.map(rowOf) : [],
  }
}

let counter = 0
export const newKey = () => `baru-${++counter}`
export function newRow(type: FieldType): Row {
  return { key: newKey(), stored: null, type, label: '', help: '', required: false, public: false, showIf: null, options: '', target: '', onDelete: 'restrict', rupiah: false, maxLength: '', min: '', max: '', initial: '', noun: '', inside: [] }
}
/** A new group or list starts with one field inside, to be renamed. */
export const startInside = (type: FieldType, shown: boolean): Row[] => type === 'group' || type === 'repeater'
  ? [{ ...newRow('text'), label: 'Nama', required: type === 'repeater', public: shown }] : []

/** The kinds the form offers inside a group or a row. Anything else there comes from a JSON file and stays as it is. */
export const INSIDE: FieldType[] = ['text', 'textarea', 'integer', 'boolean', 'date', 'select', 'image', 'link', 'email']
export const fromFile = (row: Row) => !!row.stored && !INSIDE.includes(row.stored.type)

export const addRow = (draft: Draft, type: FieldType, values: Partial<Row> = {}): Draft => ({ ...draft, rows: [...draft.rows, { ...newRow(type), ...values }] })

/** The draft of a stored type, or of a new one (null): one title field. */
export function draftOf(definition: Definition | null): Draft {
  if (!definition) {
    const title: Row = { ...newRow('text'), label: 'Judul', required: true, public: true }
    return { label: '', singular: '', hierarchical: false, titleKey: title.key, rows: [title] }
  }
  return {
    label: definition.label, singular: singularOf(definition), hierarchical: definition.hierarchical === true,
    titleKey: definition.titleField, rows: definition.fields.map(rowOf),
  }
}

export const optionsOf = (row: Row) => row.options.split('\n').map(line => line.trim()).filter(Boolean)
const whole = (value: string) => /^-?\d{1,15}$/.test(value.trim())

/** The sub-fields a group or a row stands for: stored ones keep their names, new ones are named from their labels. */
function fieldsInside(row: Row): Field[] {
  const was = row.stored && isContainer(row.stored) ? row.stored.fields : []
  // A name that is gone is not given to another field, which would take over its values.
  const taken = new Set(was.map(field => field.name))
  const used = new Set<string>()
  return row.inside.map(inner => {
    const name = inner.stored && !used.has(inner.stored.name) ? inner.stored.name : fieldName(inner.label, new Set([...taken, ...used]))
    used.add(name)
    return fieldOf(inner, name, new Map(), false)
  })
}

/** One field as the definition stores it. A property the stored field spelled out stays spelled out. */
function fieldOf(row: Row, name: string, names: Map<string, string>, top = true): Field {
  const was = row.stored as Record<string, unknown> | null
  const field: Record<string, unknown> = { name, type: row.type, label: row.label.trim() }
  const flag = (key: 'required' | 'public') => { if (row[key] || was?.[key] === false) field[key] = row[key] }
  flag('required'); flag('public')
  if (row.help.trim()) field.help = row.help.trim()
  if (row.showIf && names.has(row.showIf.source)) field.showIf = { field: names.get(row.showIf.source), value: row.showIf.value }
  const number = (key: string, value: string) => { if (value.trim()) field[key] = whole(value) ? Number(value) : value }
  switch (row.type) {
    case 'text': case 'textarea':
      number('maxLength', row.maxLength); if (row.initial) field.default = row.initial; break
    case 'markdown': number('maxLength', row.maxLength); break
    case 'integer':
      number('min', row.min); number('max', row.max); number('default', row.initial)
      if (row.rupiah) field.format = 'rupiah'
      break
    case 'boolean': if (row.initial) field.default = row.initial === 'true'; break
    case 'date': if (row.initial) field.default = row.initial; break
    case 'select': {
      field.options = optionsOf(row)
      if (row.initial && (field.options as string[]).includes(row.initial)) field.default = row.initial
      break
    }
    case 'relation': case 'relations':
      field.target = row.target
      if (row.onDelete === 'clear' || was?.onDelete !== undefined) field.onDelete = row.onDelete
      break
    case 'group': case 'repeater':
      // The form edits one level; what is deeper stays as it is stored.
      field.fields = top ? fieldsInside(row) : was?.fields
      if (row.type === 'repeater' && row.noun.trim()) field.singular = row.noun.trim()
      break
  }
  return field as Field
}

/** The field names of a draft: stored ones keep theirs, new ones are made from their labels. */
export function namesOf(draft: Draft, before: Definition | null): Map<string, string> {
  const taken = new Set(before?.fields.map(field => field.name))
  return new Map(draft.rows.map(row => {
    if (row.stored) return [row.key, row.stored.name]
    const name = fieldName(row.label, taken)
    taken.add(name)
    return [row.key, name]
  }))
}

/** The definition the draft stands for. `types` are the IDs in use, for a new type's ID. */
export function definitionOf(draft: Draft, before: Definition | null, types: ReadonlySet<string>): Definition {
  const names = namesOf(draft, before)
  const label = draft.label.trim()
  const singular = draft.singular.trim()
  const spelled = before?.singular !== undefined || (singular !== '' && singular !== label.toLowerCase())
  return {
    formatVersion: 1,
    id: before?.id ?? typeId(label, types),
    label,
    ...(spelled && singular ? { singular } : {}),
    titleField: names.get(draft.titleKey)!,
    ...(draft.hierarchical || before?.hierarchical !== undefined ? { hierarchical: draft.hierarchical } : {}),
    fields: draft.rows.map(row => fieldOf(row, names.get(row.key)!, names)),
  }
}

/** The rows a condition of `row` may look at: a choice or yes-or-no above it that has no condition itself. */
export function conditionSources(draft: Draft, row: Row): Row[] {
  const at = draft.rows.findIndex(candidate => candidate.key === row.key)
  return draft.rows.slice(0, at).filter(source => (source.type === 'select' || source.type === 'boolean') && !source.showIf)
}

const MAXIMUM: Partial<Record<FieldType, number>> = { text: 2_000, textarea: 20_000, markdown: 100_000 }

/** What is wrong with a draft, in the owner's words, keyed by `label` or `<row key>.<setting>`. */
export function draftErrors(draft: Draft): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!draft.label.trim()) errors.label = 'Beri nama jenis konten, misalnya Produk.'
  const labels = new Set<string>()
  for (const row of draft.rows) {
    const fail = (setting: string, message: string) => { errors[`${row.key}.${setting}`] = message }
    const label = row.label.trim().toLowerCase()
    if (!label) fail('label', 'Beri nama isian ini.')
    else if (labels.has(label)) fail('label', `Sudah ada isian bernama “${row.label.trim()}”.`)
    labels.add(label)
    if (row.type === 'select') {
      const options = optionsOf(row)
      if (!options.length) fail('options', 'Tulis minimal satu pilihan.')
      else if (new Set(options).size !== options.length) fail('options', 'Ada pilihan yang ditulis dua kali.')
      else if (options.length > 100 || options.some(option => option.length > 200)) fail('options', 'Paling banyak 100 pilihan, masing-masing 200 huruf.')
    }
    if ((row.type === 'relation' || row.type === 'relations') && !row.target) fail('target', 'Pilih dari jenis konten mana.')
    if (row.type === 'group' || row.type === 'repeater') {
      if (!row.inside.length) fail('inside', 'Tambah minimal satu isian di dalamnya.')
      const inner = new Set<string>()
      for (const sub of row.inside) {
        const name = sub.label.trim().toLowerCase()
        if (!name) fail(`inside.${sub.key}.label`, 'Beri nama isian ini.')
        else if (inner.has(name)) fail(`inside.${sub.key}.label`, `Sudah ada isian bernama “${sub.label.trim()}” di sini.`)
        inner.add(name)
        if (sub.type === 'select') {
          const options = optionsOf(sub)
          if (!options.length) fail(`inside.${sub.key}.options`, 'Tulis minimal satu pilihan.')
          else if (new Set(options).size !== options.length) fail(`inside.${sub.key}.options`, 'Ada pilihan yang ditulis dua kali.')
        }
      }
    }
    if (row.showIf) {
      const source = conditionSources(draft, row).find(candidate => candidate.key === row.showIf!.source)
      if (!source) fail('showIf', 'Isian syaratnya harus berada di atas isian ini.')
      else if (source.type === 'select' && !optionsOf(source).includes(row.showIf.value as string)) fail('showIf', 'Pilih jawaban yang memunculkan isian ini.')
      else if (source.type === 'boolean' && typeof row.showIf.value !== 'boolean') fail('showIf', 'Pilih jawaban yang memunculkan isian ini.')
    }
    const most = MAXIMUM[row.type]
    if (most && row.maxLength.trim() && (!whole(row.maxLength) || Number(row.maxLength) < 1 || Number(row.maxLength) > most)) fail('limits', `Paling banyak huruf harus angka 1 sampai ${most.toLocaleString('id-ID')}.`)
    if (row.type === 'integer') {
      const [min, max, initial] = [row.min, row.max, row.initial].map(value => value.trim())
      if ([min, max, initial].some(value => value && !whole(value!))) fail('limits', 'Tulis angka bulat.')
      else if (min && max && Number(min) > Number(max)) fail('limits', 'Angka paling kecil lebih besar dari yang paling besar.')
      else if (initial && ((min && Number(initial) < Number(min)) || (max && Number(initial) > Number(max)))) fail('limits', 'Isi awal di luar batas.')
    }
  }
  return errors
}
