// Content type definition files (docs/cms/SPEC.md §1 "Definition contract"). Pure: the server and, later, the MCP tools
// parse with the same function. Checks that need the database (relation targets) live in server.ts.

export const LIMITS = {
  /** A definition, serialized as Ruang stores and exports it. */
  fileBytes: 64 * 1024,
  /** One entry revision's custom data, serialized (enforced from Step 1.2). */
  revisionBytes: 256 * 1024,
  fields: 50,
  options: 100,
  optionLength: 200,
  labelLength: 100,
  helpLength: 300,
  /** Rows of a repeated field, and pictures of a gallery. */
  rows: 100,
  /** Fields inside a group or a row. */
  subFields: 20,
  /** Groups and repeated fields inside each other. */
  depth: 3,
  maxLength: {
    text: { default: 200, max: 2_000 },
    textarea: { default: 2_000, max: 20_000 },
    markdown: { default: 20_000, max: 100_000 },
  },
} as const

export const RESERVED_FIELDS = ['id', 'slug', 'parent', 'status', 'revision', 'created_at', 'updated_at', 'published_at'] as const
export const TYPE_ID = /^[a-z][a-z0-9-]{0,39}$/
const FIELD_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** The field shows only while the field `field`, a select or yes-or-no field above it, holds `value`. */
export type ShowIf = { field: string; value: string | boolean }
type Base = { name: string; label: string; required?: boolean; public?: boolean; help?: string; showIf?: ShowIf }
export type Field =
  | (Base & { type: 'text' | 'textarea'; maxLength?: number; default?: string })
  | (Base & { type: 'markdown'; maxLength?: number })
  | (Base & { type: 'integer'; min?: number; max?: number; default?: number; format?: 'rupiah' })
  | (Base & { type: 'boolean'; default?: boolean })
  | (Base & { type: 'date'; default?: string })
  | (Base & { type: 'select'; options: string[]; default?: string })
  | (Base & { type: 'image' })
  | (Base & { type: 'relation'; target: string; onDelete?: 'restrict' | 'clear' })
  /** Several entries of another type, in order. */
  | (Base & { type: 'relations'; target: string; onDelete?: 'restrict' | 'clear' })
  /** A web address or a site path. */
  | (Base & { type: 'link' })
  | (Base & { type: 'email' })
  /** Several pictures in order. */
  | (Base & { type: 'gallery' })
  /** Fields that belong together. Sub-fields have no `showIf`. */
  | (Base & { type: 'group'; fields: Field[] })
  /** Rows of the same fields, in order. `singular` is what one row is called, as in “Tambah varian”. */
  | (Base & { type: 'repeater'; singular?: string; fields: Field[] })
export type FieldType = Field['type']
export type Container = Extract<Field, { fields: Field[] }>

export type Definition = {
  formatVersion: 1
  id: string
  label: string
  /** What one entry is called, as in “Tambah produk” (`singularOf` when absent). */
  singular?: string
  titleField: string
  hierarchical?: boolean
  fields: Field[]
}

/** A problem in a definition, at a path such as `fields[2].maxLength`. */
export type DefinitionError = { path: string; message: string }

export type ContentTypeSummary = { id: string; label: string; schemaVersion: number; hierarchical: boolean; fieldCount: number; updatedAt: string }
export type SchemaRevision = { version: number; createdAt: string; createdBy: string | null }
export type ContentType = { id: string; schemaVersion: number; definition: Definition; history: SchemaRevision[] }

export type DefinitionChange = { kind: 'add' | 'remove' | 'change'; field?: string; message: string }
/** What activating a definition would do. `baseVersion` is 0 for a new type; pass it back as `expectedSchemaVersion`. */
export type DryRun = { isNew: boolean; baseVersion: number; changes: DefinitionChange[]; conflicts: DefinitionConflict[] }
/** A change that existing entries or published templates block. A migration (Phase 5) is the way through. */
export type DefinitionConflict = { field?: string; message: string; entries: number[]; templates?: string[] }

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: 'Teks', textarea: 'Teks panjang', markdown: 'Markdown', integer: 'Bilangan bulat', boolean: 'Ya/tidak',
  date: 'Tanggal', select: 'Pilihan', image: 'Gambar', relation: 'Relasi', relations: 'Beberapa relasi', link: 'Tautan', email: 'Email', gallery: 'Galeri', group: 'Kelompok', repeater: 'Daftar berbaris',
}

// Extra properties per type, in the order Ruang writes them.
const FIELD_PROPS: Record<FieldType, readonly string[]> = {
  text: ['maxLength', 'default'], textarea: ['maxLength', 'default'], markdown: ['maxLength'],
  integer: ['min', 'max', 'default', 'format'], boolean: ['default'], date: ['default'], select: ['options', 'default'],
  image: [], relation: ['target', 'onDelete'], relations: ['target', 'onDelete'], link: [], email: [], gallery: [], group: ['fields'], repeater: ['singular', 'fields'],
}
const BASE_PROPS = ['name', 'type', 'label', 'required', 'public', 'help', 'showIf']
const TOP_KEYS = ['formatVersion', 'id', 'label', 'singular', 'titleField', 'hierarchical', 'fields']

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const has = (object: object, key: string) => Object.hasOwn(object, key)
/** A valid calendar date written as YYYY-MM-DD. */
/** A link target a template may use: https, mailto, tel, or a site path. Never javascript:, data:, or `//host`. */
export const safeUrl = (url: unknown): url is string =>
  typeof url === 'string' && url.length <= 2000 && (/^(https?:\/\/|mailto:|tel:)/i.test(url) || /^\/(?!\/)[^\s\\]*$/.test(url))

export const isDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}
const format = (n: number) => n.toLocaleString('id-ID')

/** The effective maximum length of a text-like field. */
export const maxLengthOf = (field: Extract<Field, { maxLength?: number }>) => field.maxLength ?? LIMITS.maxLength[field.type].default

/** What one entry of the type is called in the owner's screens. */
export const singularOf = (definition: Definition) => definition.singular ?? definition.label.toLowerCase()
export const rupiah = (value: number) => `Rp ${value.toLocaleString('id-ID')}`

/** Whether a field shows for these values. An empty yes-or-no value counts as “no”. */
export function isShown(field: Field, data: Record<string, unknown>): boolean {
  if (!field.showIf) return true
  const value = data[field.showIf.field]
  return (value === undefined || value === null || value === '' ? false : value) === field.showIf.value
}

/** The values of the fields that show. */
export function shownData<T>(definition: Definition, data: Record<string, T>): Record<string, T> {
  const hidden = new Set(definition.fields.filter(field => !isShown(field, data)).map(field => field.name))
  return hidden.size ? Object.fromEntries(Object.entries(data).filter(([name]) => !hidden.has(name))) : data
}

// ---- Nested values (SPEC §7.4) ------------------------------------------------------------------------------------

export const isContainer = (field: Field): field is Container => field.type === 'group' || field.type === 'repeater'
/** A field that chooses entries of another type, one or several. */
export const isRelation = (field: Field): field is Extract<Field, { type: 'relation' | 'relations' }> => field.type === 'relation' || field.type === 'relations'
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const capitalized = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** What one row of a repeated field is called, as a message or a heading starts. */
export const rowWord = (field: Extract<Field, { type: 'repeater' }>) => capitalized(field.singular ?? field.label)

function publicValues(fields: Field[], data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of fields) {
    const value = data[field.name]
    if (!field.public || value === undefined) continue
    if (field.type === 'group') {
      const inner = isRecord(value) ? publicValues(field.fields, value) : {}
      if (Object.keys(inner).length) out[field.name] = inner
    } else if (field.type === 'repeater') {
      const rows = (Array.isArray(value) ? value : []).filter(isRecord).map(row => publicValues(field.fields, row)).filter(row => Object.keys(row).length)
      if (rows.length) out[field.name] = rows
    } else out[field.name] = value
  }
  return out
}

/**
 * What visitors may get of an entry: public at every level, and shown. Rows and groups with nothing left are dropped.
 * Everything that reaches a page, a list, a feed, or a preview goes through here.
 */
export function publicData<T>(definition: Definition, data: Record<string, T>): Record<string, T> {
  return publicValues(definition.fields, shownData(definition, data)) as Record<string, T>
}

/** A value that is not a group or a list of rows, with where it is. */
export type Leaf = {
  field: Exclude<Field, Container>
  value: unknown
  /** Where the value is: `varian.1.foto`. */
  path: string
  /** The field's place in the definition, without row numbers: `varian.foto`. */
  name: string
  /** The rows and groups around it, as a message starts: “Varian 2: ”. */
  prefix: string
  /** Whether visitors may see it: public at every level, and shown. */
  public: boolean
}

function walk(fields: Field[], data: Record<string, unknown>, at: Pick<Leaf, 'path' | 'name' | 'prefix' | 'public'>, found: Leaf[]) {
  for (const field of fields) {
    const value = data[field.name]
    if (value === undefined || value === null) continue
    const here = { path: at.path + field.name, name: at.name + field.name, prefix: at.prefix, public: at.public && field.public === true && isShown(field, data) }
    if (field.type === 'group') {
      if (isRecord(value)) walk(field.fields, value, { ...here, path: `${here.path}.`, name: `${here.name}.`, prefix: `${here.prefix}${field.label}: ` }, found)
    } else if (field.type === 'repeater') {
      if (Array.isArray(value)) value.forEach((row, index) => {
        if (isRecord(row)) walk(field.fields, row, { ...here, path: `${here.path}.${index}.`, name: `${here.name}.`, prefix: `${here.prefix}${rowWord(field)} ${index + 1}: ` }, found)
      })
    } else found.push({ field, value, ...here })
  }
}

/** Every value of an entry, however deep, in form order. A hidden or private one is there too, marked not public. */
export function leaves(definition: Definition, data: Record<string, unknown>): Leaf[] {
  const found: Leaf[] = []
  walk(definition.fields, data, { path: '', name: '', prefix: '', public: true }, found)
  return found
}

/** The field at a place in the definition, such as `varian.foto`. */
export function fieldAt(definition: Definition, name: string): Field | undefined {
  let fields = definition.fields
  let found: Field | undefined
  for (const part of name.split('.')) {
    found = fields.find(field => field.name === part)
    if (!found) return undefined
    fields = isContainer(found) ? found.fields : []
  }
  return found
}

/** The labels down to a place, as the owner reads it: “Varian › Foto varian”. */
export function pathLabel(definition: Definition, name: string): string | undefined {
  const parts = name.split('.')
  const labels = parts.map((_, index) => fieldAt(definition, parts.slice(0, index + 1).join('.'))?.label)
  return labels.every(label => label !== undefined) ? labels.join(' › ') : undefined
}

/** Every field of a definition, sub-fields included: its name path (`varian.foto`) and its place in the file. */
export function* allFields(fields: Field[], path = 'fields', within = ''): Generator<{ field: Field; name: string; path: string }> {
  for (const [index, field] of fields.entries()) {
    yield { field, name: within + field.name, path: `${path}[${index}]` }
    if (isContainer(field)) yield* allFields(field.fields, `${path}[${index}].fields`, `${within}${field.name}.`)
  }
}

// ---- Paths ----------------------------------------------------------------------------------------------------------
// A value is named by its path, `varian.1.foto`; a field by the same without row numbers, `varian.foto`.

export const fieldPath = (path: string) => path.replace(/\.\d+(?=\.|$)/g, '')
/** The path one level up, or '' at the top. */
export const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('.')))

export const valueAt = (data: unknown, path: string): unknown => path.split('.').reduce<unknown>(
  (value, part) => value && typeof value === 'object' && Object.hasOwn(value, part) ? (value as Record<string, unknown>)[part] : undefined, data)

/** Puts a value at a path, making the groups on the way. False when a row or group on the way is not there. */
export function setAt(data: Record<string, unknown>, path: string, value: unknown): boolean {
  const parts = path.split('.')
  if (parts.includes('__proto__')) return false
  let holder: Record<string, unknown> = data
  for (const [index, part] of parts.slice(0, -1).entries()) {
    if (!Object.hasOwn(holder, part)) {
      // Rows are never made: a number names one that is there.
      if (Array.isArray(holder) || /^\d+$/.test(parts[index + 1]!)) return false
      holder[part] = {}
    }
    const inner = holder[part]
    if (!inner || typeof inner !== 'object') return false
    holder = inner as Record<string, unknown>
  }
  if (Array.isArray(holder)) return false
  holder[parts.at(-1)!] = value
  return true
}

/** Where the field `name` can have a value: the entry itself, a group, or every row. */
export function holdersOf(data: Record<string, unknown>, name: string): { holder: Record<string, unknown>; key: string; path: string }[] {
  const parts = name.split('.')
  const key = parts.pop()!
  let found = [{ holder: data, path: '' }]
  for (const part of parts) {
    found = found.flatMap(({ holder, path }) => {
      const value = holder[part]
      if (Array.isArray(value)) return value.flatMap((row, index) => isRecord(row) ? [{ holder: row, path: `${path}${part}.${index}.` }] : [])
      return isRecord(value) ? [{ holder: value, path: `${path}${part}.` }] : []
    })
  }
  return found.map(({ holder, path }) => ({ holder, key, path: path + key }))
}

/** The rows and groups around a value, as a title says them: “Varian 2”, “Kontak”. '' at the top. */
export function placeOf(definition: Definition, path: string): string {
  const parts = path.split('.')
  const places: string[] = []
  let fields = definition.fields
  for (let index = 0; index < parts.length - 1; index++) {
    const field = fields.find(candidate => candidate.name === parts[index])
    if (!field || !isContainer(field)) break
    if (field.type === 'repeater' && /^\d+$/.test(parts[index + 1]!)) places.push(`${rowWord(field)} ${Number(parts[++index]) + 1}`)
    else places.push(field.label)
    fields = field.fields
  }
  return places.join(', ')
}

/**
 * Checks a definition file against the contract and returns it with keys in Ruang's order, so that storing and exporting
 * it gives the same bytes. Errors are in Indonesian, with a path.
 */
export function parseDefinition(value: unknown): { definition: Definition } | { errors: DefinitionError[] } {
  const errors: DefinitionError[] = []
  const fail = (path: string, message: string) => { errors.push({ path, message }) }
  if (!isObject(value)) return { errors: [{ path: '$', message: 'Isi berkas harus objek JSON.' }] }

  for (const key of Object.keys(value)) if (!TOP_KEYS.includes(key)) fail(key, `Kunci “${key}” tidak dikenal.`)
  if (value.formatVersion !== 1) fail('formatVersion', 'formatVersion harus 1.')
  if (typeof value.id !== 'string' || !TYPE_ID.test(value.id)) fail('id', 'ID tipe harus huruf kecil, angka, atau tanda hubung, diawali huruf, paling panjang 40 karakter.')
  const label = parseLabel(value.label, 'label', fail)
  const singular = has(value, 'singular') ? parseLabel(value.singular, 'singular', fail) : undefined
  if (has(value, 'hierarchical') && typeof value.hierarchical !== 'boolean') fail('hierarchical', 'hierarchical harus true atau false.')

  const fields: Field[] = []
  const listed = Array.isArray(value.fields) && value.fields.length >= 1 && value.fields.length <= LIMITS.fields
  if (!listed) {
    fail('fields', `fields berisi 1 sampai ${LIMITS.fields} field.`)
  } else {
    const seen = new Set<string>()
    for (const [index, raw] of (value.fields as unknown[]).entries()) {
      const field = parseField(raw, `fields[${index}]`, fail)
      if (!field) continue
      if (seen.has(field.name)) fail(`fields[${index}].name`, `Nama field “${field.name}” dipakai lebih dari sekali.`)
      seen.add(field.name)
      if (field.showIf) {
        const problem = conditionProblem(field, field.showIf, fields, value.titleField)
        if (problem) fail(`fields[${index}].showIf`, problem)
      }
      fields.push(field)
    }
  }

  if (listed) {
    const title = fields.find(field => field.name === value.titleField)
    if (typeof value.titleField !== 'string' || !title) fail('titleField', 'titleField harus nama salah satu field.')
    else if (title.type !== 'text') fail('titleField', 'titleField harus field bertipe text.')
  }
  if (errors.length) return { errors }

  const definition: Definition = {
    formatVersion: 1,
    id: value.id as string,
    label: label!,
    ...(singular === undefined ? {} : { singular }),
    titleField: value.titleField as string,
    ...(has(value, 'hierarchical') ? { hierarchical: value.hierarchical as boolean } : {}),
    fields,
  }
  if (new TextEncoder().encode(JSON.stringify(definition)).length > LIMITS.fileBytes) {
    return { errors: [{ path: '$', message: `Definisi melebihi ${format(LIMITS.fileBytes / 1024)} KB.` }] }
  }
  return { definition }
}

function parseLabel(value: unknown, path: string, fail: (path: string, message: string) => void): string | undefined {
  const label = typeof value === 'string' ? value.trim() : ''
  if (!label || label.length > LIMITS.labelLength) { fail(path, `Label wajib diisi, paling panjang ${LIMITS.labelLength} karakter.`); return undefined }
  return label
}

/** What is wrong with a condition, given the fields above it. */
function conditionProblem(field: Field, condition: ShowIf, above: Field[], titleField: unknown): string | null {
  if (field.name === titleField) return 'Field judul selalu tampil, jadi tidak boleh bersyarat.'
  const source = above.find(candidate => candidate.name === condition.field)
  if (!source || (source.type !== 'select' && source.type !== 'boolean')) return 'Syarat harus menunjuk field select atau boolean di atas field ini.'
  if (source.showIf) return `Field “${source.name}” sendiri bersyarat, jadi tidak bisa jadi syarat.`
  if (source.type === 'boolean') return typeof condition.value === 'boolean' ? null : 'value harus true atau false.'
  return source.options.includes(condition.value as string) ? null : `value harus salah satu pilihan field “${source.name}”.`
}

/** The fields of a group or a repeated field, `depth` containers down. */
function parseSubFields(raw: unknown, path: string, depth: number, fail: (path: string, message: string) => void): Field[] | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > LIMITS.subFields) { fail(path, `fields berisi 1 sampai ${LIMITS.subFields} field.`); return undefined }
  const fields: Field[] = []
  const seen = new Set<string>()
  let ok = true
  for (const [index, item] of raw.entries()) {
    const field = parseField(item, `${path}[${index}]`, fail, depth)
    if (!field) { ok = false; continue }
    if (seen.has(field.name)) { ok = false; fail(`${path}[${index}].name`, `Nama field “${field.name}” dipakai lebih dari sekali.`) }
    seen.add(field.name)
    if (field.showIf) { ok = false; fail(`${path}[${index}].showIf`, 'Field di dalam kelompok atau baris tidak bisa bersyarat.') }
    fields.push(field)
  }
  return ok ? fields : undefined
}

function parseField(raw: unknown, path: string, fail: (path: string, message: string) => void, depth = 0): Field | undefined {
  if (!isObject(raw)) { fail(path, 'Field harus objek.'); return undefined }
  const type = raw.type as FieldType
  if (typeof raw.type !== 'string' || !has(FIELD_PROPS, raw.type)) {
    fail(`${path}.type`, `Jenis field tidak dikenal. Pilihan: ${Object.keys(FIELD_PROPS).join(', ')}.`)
    return undefined
  }
  const props = FIELD_PROPS[type]
  let ok = true
  const bad = (key: string, message: string) => { ok = false; fail(`${path}.${key}`, message) }

  for (const key of Object.keys(raw)) if (!BASE_PROPS.includes(key) && !props.includes(key)) bad(key, `Field ${type} tidak menerima “${key}”.`)
  const name = raw.name
  if (typeof name !== 'string' || !FIELD_NAME.test(name)) bad('name', 'Nama field harus huruf kecil, angka, atau garis bawah, diawali huruf, paling panjang 40 karakter.')
  // Inside a group or a row nothing of Ruang's is in the way.
  else if (!depth && (RESERVED_FIELDS as readonly string[]).includes(name)) bad('name', `“${name}” dipakai Ruang dan tidak boleh jadi nama field.`)
  const label = parseLabel(raw.label, `${path}.label`, fail)
  if (!label) ok = false
  for (const key of ['required', 'public']) if (has(raw, key) && typeof raw[key] !== 'boolean') bad(key, `${key} harus true atau false.`)
  if (has(raw, 'help') && (typeof raw.help !== 'string' || !raw.help.trim() || raw.help.length > LIMITS.helpLength)) bad('help', `help harus teks paling panjang ${LIMITS.helpLength} karakter.`)
  if (has(raw, 'format') && props.includes('format') && raw.format !== 'rupiah') bad('format', 'format hanya boleh rupiah.')
  if (has(raw, 'showIf')) {
    const condition = raw.showIf
    const shaped = isObject(condition) && Object.keys(condition).every(key => key === 'field' || key === 'value')
      && typeof condition.field === 'string' && (typeof condition.value === 'string' || typeof condition.value === 'boolean')
    if (!shaped) bad('showIf', 'showIf berisi field dan value.')
  }

  if (has(raw, 'maxLength') && props.includes('maxLength')) {
    const max = LIMITS.maxLength[type as 'text' | 'textarea' | 'markdown'].max
    if (!Number.isInteger(raw.maxLength) || (raw.maxLength as number) < 1 || (raw.maxLength as number) > max) bad('maxLength', `maxLength harus bilangan bulat antara 1 dan ${format(max)}.`)
  }
  const hasDefault = has(raw, 'default')
  switch (type) {
    case 'text':
    case 'textarea': {
      const max = Number.isInteger(raw.maxLength) ? raw.maxLength as number : LIMITS.maxLength[type].default
      if (hasDefault && (typeof raw.default !== 'string' || raw.default.length > max)) bad('default', `default harus teks paling panjang ${format(max)} karakter.`)
      break
    }
    case 'integer': {
      for (const key of ['min', 'max']) if (has(raw, key) && !Number.isSafeInteger(raw[key])) bad(key, `${key} harus bilangan bulat.`)
      const min = Number.isSafeInteger(raw.min) ? raw.min as number : -Infinity
      const max = Number.isSafeInteger(raw.max) ? raw.max as number : Infinity
      if (min > max) bad('min', 'min tidak boleh lebih besar dari max.')
      if (hasDefault && (!Number.isSafeInteger(raw.default) || (raw.default as number) < min || (raw.default as number) > max)) bad('default', 'default harus bilangan bulat dalam batas min dan max.')
      break
    }
    case 'boolean':
      if (hasDefault && typeof raw.default !== 'boolean') bad('default', 'default harus true atau false.')
      break
    case 'date':
      if (hasDefault && !isDate(raw.default)) bad('default', 'default harus tanggal dengan format YYYY-MM-DD.')
      break
    case 'select': {
      const options = raw.options
      if (!Array.isArray(options) || options.length < 1 || options.length > LIMITS.options) {
        bad('options', `options berisi 1 sampai ${LIMITS.options} pilihan.`)
      } else if (options.some(option => typeof option !== 'string' || !option.trim() || option.length > LIMITS.optionLength)) {
        bad('options', `Setiap pilihan berupa teks tidak kosong, paling panjang ${LIMITS.optionLength} karakter.`)
      } else if (new Set(options).size !== options.length) {
        bad('options', 'Pilihan tidak boleh ganda.')
      } else if (hasDefault && !options.includes(raw.default)) {
        bad('default', 'default harus salah satu pilihan.')
      }
      break
    }
    case 'relation':
    case 'relations':
      if (typeof raw.target !== 'string' || !TYPE_ID.test(raw.target)) bad('target', 'target harus ID tipe konten.')
      if (has(raw, 'onDelete') && raw.onDelete !== 'restrict' && raw.onDelete !== 'clear') bad('onDelete', 'onDelete harus restrict atau clear.')
      else if (raw.onDelete === 'clear' && raw.required === true) bad('onDelete', 'Relasi wajib tidak bisa memakai onDelete clear.')
      break
    case 'group':
    case 'repeater':
      if (depth >= LIMITS.depth) bad('type', `Kelompok dan daftar berbaris paling dalam ${LIMITS.depth} tingkat.`)
      break
  }
  const inner = ok && (type === 'group' || type === 'repeater') ? parseSubFields(raw.fields, `${path}.fields`, depth + 1, fail) : undefined
  const singular = type === 'repeater' && has(raw, 'singular') ? parseLabel(raw.singular, `${path}.singular`, fail) : undefined
  if (!ok || ((type === 'group' || type === 'repeater') && (!inner || (has(raw, 'singular') && !singular)))) return undefined

  const field: Record<string, unknown> = { name, type, label }
  for (const key of ['required', 'public', 'help', 'showIf', ...props]) if (has(raw, key)) field[key] = raw[key]
  if (field.showIf) field.showIf = { field: (raw.showIf as ShowIf).field, value: (raw.showIf as ShowIf).value }
  if (inner) field.fields = inner
  if (singular) field.singular = singular
  return field as Field
}
