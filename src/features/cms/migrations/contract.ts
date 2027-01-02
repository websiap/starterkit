// Schema migrations (docs/cms/SPEC.md §1 "Schema migrations"). Pure: the Durable Object, the admin, and the MCP tools
// parse and plan with the same functions. A migration moves one content type from its base schema version to a new
// definition, with ordered operations, fixed converters, and per-entry values. Checks that need the database live in
// server.ts.
import { isAddress } from '@/features/mail/contract'
import { allFields, fieldAt, holdersOf, isContainer, isDate, parentPath, parseDefinition, type Definition, type DefinitionError, type Field, type FieldType, safeUrl } from '@/features/cms/content-types/contract'
import type { EntryData } from '@/features/cms/entries/contract'
import type { Node } from '@/features/cms/templates/contract'

export const MIGRATION_LIMITS = {
  /**
   * What one migration may rewrite, so that it fits in one write. Both were measured in local workerd (SPEC §1): memory
   * is what runs out, not the row quota. Up to about 8 million characters a save takes a few seconds; at twice that it
   * takes tens of seconds.
   */
  entries: 1000,
  /** Characters of the stored values (draft and published) of the entries rewritten. */
  textLength: 8_000_000,
  operations: 50,
  /** The whole document, serialized. */
  fileBytes: 512 * 1024,
} as const

/**
 * The converters a `changeType` may name. Each is a fixed rule from some field types to one type; none runs code.
 * A value a converter cannot read is a failure that `values` must answer.
 */
export const CONVERTERS = {
  /** "85000", "85.000", "Rp 85.000" → 85000. Text with words or decimals fails. */
  digits: { from: ['text', 'textarea', 'select'], to: 'integer', label: 'Angka dari teks' },
  /** Any value as plain text. */
  text: { from: ['textarea', 'markdown', 'integer', 'date', 'select', 'boolean', 'link', 'email'], to: 'text', label: 'Teks' },
  /** Text or long text as a long text, unchanged. */
  textarea: { from: ['text', 'markdown', 'select', 'integer', 'date', 'link', 'email'], to: 'textarea', label: 'Teks panjang' },
  /** Plain text as Markdown, with Markdown characters escaped so the text reads the same. */
  markdown: { from: ['text', 'textarea'], to: 'markdown', label: 'Markdown dari teks biasa' },
  /** "2026-11-29" or "29/11/2026" → 2026-11-29. */
  date: { from: ['text'], to: 'date', label: 'Tanggal dari teks' },
  /** ya/tidak, true/false, 1/0 → boolean. */
  boolean: { from: ['text', 'select', 'integer'], to: 'boolean', label: 'Ya atau tidak' },
  /** A text value kept when it is one of the new options. */
  select: { from: ['text'], to: 'select', label: 'Pilihan dari teks' },
  /** One picture → a gallery holding it. */
  gallery: { from: ['image'], to: 'gallery', label: 'Galeri dari gambar' },
  /** A text kept when it is a web address or a site path. */
  link: { from: ['text', 'textarea'], to: 'link', label: 'Tautan dari teks' },
  /** A text kept when it is an email address. */
  email: { from: ['text', 'textarea'], to: 'email', label: 'Email dari teks' },
  /** One chosen entry → a list holding it. */
  relations: { from: ['relation'], to: 'relations', label: 'Beberapa isi dari satu' },
} as const satisfies Record<string, { from: readonly FieldType[]; to: FieldType; label: string }>
export type ConverterName = keyof typeof CONVERTERS

/** `field`, `from`, and `to` are field names, with a dot for a sub-field: `varian.harga`. */
export type Operation =
  | { op: 'rename'; from: string; to: string }
  | { op: 'remove'; field: string }
  | { op: 'changeType'; field: string; to: FieldType; convert: ConverterName }
  | { op: 'require'; field: string; default?: string | number | boolean }

/** Values for one entry: its working draft, its published revision, or both (applied first, then the specific ones). */
export type EntryValues = { draft?: Record<string, unknown>; published?: Record<string, unknown>; both?: Record<string, unknown> }

export type MigrationDocument = {
  formatVersion: 1
  type: string
  baseSchemaVersion: number
  definition: Definition
  operations: Operation[]
  values: Record<string, EntryValues>
  /** New layouts for templates of the type that the change would break, by template ID. */
  templates: Record<string, Node>
}
export type MigrationError = { path: string; message: string }

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const FIELD = /^[a-z][a-z0-9_]{0,39}(\.[a-z][a-z0-9_]{0,39}){0,3}$/

/** Checks the document's shape and its definition. The plan (`planMigration`) checks the operations against the types. */
export function parseMigrationDocument(value: unknown): { document: MigrationDocument } | { errors: MigrationError[] } {
  const errors: MigrationError[] = []
  const fail = (path: string, message: string) => { errors.push({ path, message }) }
  if (!isObject(value)) return { errors: [{ path: '$', message: 'Dokumen migrasi harus objek JSON.' }] }
  if (JSON.stringify(value).length > MIGRATION_LIMITS.fileBytes) return { errors: [{ path: '$', message: `Dokumen migrasi paling besar ${MIGRATION_LIMITS.fileBytes / 1024} KB.` }] }
  for (const key of Object.keys(value)) {
    if (!['formatVersion', 'type', 'baseSchemaVersion', 'definition', 'operations', 'values', 'templates'].includes(key)) fail(key, `Kunci “${key}” tidak dikenal.`)
  }
  if (value.formatVersion !== 1) fail('formatVersion', 'formatVersion harus 1.')
  if (typeof value.type !== 'string') fail('type', 'type harus ID tipe konten.')
  if (typeof value.baseSchemaVersion !== 'number' || !Number.isInteger(value.baseSchemaVersion) || value.baseSchemaVersion < 1) {
    fail('baseSchemaVersion', 'baseSchemaVersion harus versi skema asal (bilangan bulat, mulai 1).')
  }

  let definition: Definition | null = null
  const parsed = parseDefinition(value.definition)
  if ('errors' in parsed) parsed.errors.forEach((error: DefinitionError) => fail(`definition.${error.path}`, error.message))
  else {
    definition = parsed.definition
    if (definition.id !== value.type) fail('definition.id', 'definition.id harus sama dengan type.')
  }

  const operations: Operation[] = []
  if (!Array.isArray(value.operations)) fail('operations', 'operations harus daftar.')
  else if (value.operations.length > MIGRATION_LIMITS.operations) fail('operations', `Paling banyak ${MIGRATION_LIMITS.operations} operasi.`)
  else value.operations.forEach((raw, index) => {
    const at = `operations[${index}]`
    if (!isObject(raw)) { fail(at, 'Operasi harus objek.'); return }
    const keys = Object.keys(raw)
    const only = (...allowed: string[]) => keys.filter(key => !allowed.includes(key)).forEach(key => fail(`${at}.${key}`, `Kunci “${key}” tidak dikenal untuk ${String(raw.op)}.`))
    const name = (key: string) => {
      if (typeof raw[key] !== 'string' || !FIELD.test(raw[key])) { fail(`${at}.${key}`, `${key} harus nama field.`); return false }
      return true
    }
    switch (raw.op) {
      case 'rename':
        only('op', 'from', 'to')
        if (name('from') && name('to')) operations.push({ op: 'rename', from: raw.from as string, to: raw.to as string })
        break
      case 'remove':
        only('op', 'field')
        if (name('field')) operations.push({ op: 'remove', field: raw.field as string })
        break
      case 'changeType': {
        only('op', 'field', 'to', 'convert')
        const convert = raw.convert as ConverterName
        if (!Object.hasOwn(CONVERTERS, convert)) fail(`${at}.convert`, `convert harus salah satu dari: ${Object.keys(CONVERTERS).join(', ')}.`)
        else if (raw.to !== CONVERTERS[convert].to) fail(`${at}.to`, `Konverter ${convert} menghasilkan ${CONVERTERS[convert].to}, bukan ${String(raw.to)}.`)
        else if (name('field')) operations.push({ op: 'changeType', field: raw.field as string, to: raw.to as FieldType, convert })
        break
      }
      case 'require':
        only('op', 'field', 'default')
        if (raw.default !== undefined && !['string', 'number', 'boolean'].includes(typeof raw.default)) fail(`${at}.default`, 'default harus teks, angka, atau boolean.')
        else if (name('field')) operations.push({ op: 'require', field: raw.field as string, ...(raw.default !== undefined ? { default: raw.default as string | number | boolean } : {}) })
        break
      default:
        fail(`${at}.op`, 'op harus rename, remove, changeType, atau require.')
    }
  })

  const values: Record<string, EntryValues> = {}
  if (value.values !== undefined && !isObject(value.values)) fail('values', 'values harus objek dengan ID entri sebagai kunci.')
  else for (const [id, raw] of Object.entries(value.values ?? {})) {
    const at = `values.${id}`
    if (!/^[1-9]\d{0,15}$/.test(id)) { fail(at, 'Kunci values harus ID entri.'); continue }
    if (!isObject(raw) || !Object.keys(raw).length) { fail(at, 'Isi dengan draft, published, atau both.'); continue }
    const entry: EntryValues = {}
    for (const [which, fields] of Object.entries(raw)) {
      if (which !== 'draft' && which !== 'published' && which !== 'both') fail(`${at}.${which}`, 'Hanya draft, published, atau both.')
      else if (!isObject(fields)) fail(`${at}.${which}`, 'Nilai harus objek field → nilai.')
      else entry[which] = fields
    }
    values[id] = entry
  }

  const templates: Record<string, Node> = {}
  if (value.templates !== undefined && !isObject(value.templates)) fail('templates', 'templates harus objek ID template → layout.')
  else for (const [id, layout] of Object.entries(value.templates ?? {})) {
    if (!isObject(layout)) fail(`templates.${id}`, 'Layout harus objek node.')
    else templates[id] = layout as Node
  }

  if (errors.length || !definition) return { errors }
  return { document: { formatVersion: 1, type: value.type as string, baseSchemaVersion: value.baseSchemaVersion as number, definition, operations, values, templates } }
}

/** What the operations do, checked against the old and new definitions. */
export type Plan = {
  operations: Operation[]
  /** Old field name → new name, after renames. Sub-fields by path. */
  renames: Record<string, string>
}

const fieldsByName = (definition: Definition) => new Map([...allFields(definition.fields)].map(found => [found.name, found.field]))
/** Inside `name`, or `name` itself. */
const within = (path: string, name: string) => path === name || path.startsWith(`${name}.`)

/**
 * Checks that the operations explain every difference between `before` and `after`: a field that disappears needs
 * `rename` or `remove`, a type change needs `changeType`, and a field that becomes required (or is new and required)
 * needs `require`. Sub-fields follow the same rules, inside a group or a row that stays. Other changes (labels, rules,
 * public) are checked on the data.
 */
export function planMigration(before: Definition, after: Definition, operations: Operation[]): { plan: Plan } | { errors: MigrationError[] } {
  const errors: MigrationError[] = []
  const fail = (path: string, message: string) => { errors.push({ path, message }) }
  const old = fieldsByName(before)
  const next = fieldsByName(after)
  // The name each old field has now, as the operations run; null once removed.
  const current = new Map<string, string | null>([...old.keys()].map(name => [name, name]))
  const originalOf = (name: string) => [...current].find(([, now]) => now === name)?.[0]
  const typeOf = new Map<string, FieldType>([...old].map(([name, field]) => [name, field.type]))
  const required = new Set<string>()

  operations.forEach((operation, index) => {
    const at = `operations[${index}]`
    switch (operation.op) {
      case 'rename': {
        const { from, to } = operation
        if (originalOf(from) === undefined) { fail(`${at}.from`, `Field “${from}” tidak ada di titik ini.`); return }
        if (parentPath(from) !== parentPath(to)) { fail(`${at}.to`, 'Isian hanya bisa diganti nama, tidak dipindahkan.'); return }
        if (originalOf(to) !== undefined) { fail(`${at}.to`, `Field “${to}” sudah ada.`); return }
        if (!next.has(to)) { fail(`${at}.to`, `Field “${to}” tidak ada di definisi baru.`); return }
        // A renamed group or list takes its sub-fields along.
        for (const [original, now] of current) {
          if (now === null || !within(now, from)) continue
          const renamed = to + now.slice(from.length)
          current.set(original, renamed)
          typeOf.set(renamed, typeOf.get(now)!)
        }
        return
      }
      case 'remove': {
        if (originalOf(operation.field) === undefined) { fail(`${at}.field`, `Field “${operation.field}” tidak ada di titik ini.`); return }
        if (next.has(operation.field)) { fail(`${at}.field`, `Field “${operation.field}” masih ada di definisi baru. Hapus dari definisi atau ganti dengan rename.`); return }
        for (const [original, now] of current) if (now !== null && within(now, operation.field)) current.set(original, null)
        return
      }
      case 'changeType': {
        const field = next.get(operation.field)
        const from = typeOf.get(operation.field)
        if (originalOf(operation.field) === undefined || !from) { fail(`${at}.field`, `Field “${operation.field}” tidak ada di titik ini.`); return }
        if (!field || field.type !== operation.to) { fail(`${at}.to`, `Di definisi baru, “${operation.field}” harus berjenis ${operation.to}.`); return }
        if (!(CONVERTERS[operation.convert].from as readonly string[]).includes(from)) {
          fail(`${at}.convert`, `Konverter ${operation.convert} tidak bisa mengubah ${from}. Bisa dari: ${CONVERTERS[operation.convert].from.join(', ')}.`)
          return
        }
        typeOf.set(operation.field, operation.to)
        return
      }
      case 'require': {
        const field = next.get(operation.field)
        if (!field?.required) { fail(`${at}.field`, `Field “${operation.field}” harus wajib di definisi baru.`); return }
        if (operation.default !== undefined && !valueFits(field, operation.default)) fail(`${at}.default`, `default tidak cocok dengan jenis field “${operation.field}”.`)
        required.add(operation.field)
      }
    }
  })

  /** Whether the fields around `name` are still there: inside a gone or a new group, its own line says it all. */
  const stays = (name: string, survivors: Map<string, string>) => {
    const parent = parentPath(name)
    const field = parent ? next.get(parent) : undefined
    return !parent || (!!field && isContainer(field) && survivors.has(parent))
  }
  const survivors = new Map([...current].filter(([, name]) => name !== null).map(([original, name]) => [name!, original]))
  // Every difference needs an operation.
  for (const [original, name] of current) {
    if (name !== null && !next.has(name) && stays(name, survivors)) fail('definition', `Field “${original}” tidak ada di definisi baru. Tambahkan operasi rename atau remove.`)
  }
  for (const [name, field] of next) {
    if (!stays(name, survivors)) continue
    const original = survivors.get(name)
    if (original === undefined) {
      if (field.required && !required.has(name)) fail('definition', `Field baru “${name}” wajib. Tambahkan operasi require (boleh dengan default).`)
      continue
    }
    if (typeOf.get(name) !== field.type) fail('definition', `Jenis field “${name}” berubah. Tambahkan operasi changeType dengan konverter.`)
    if (field.required && !old.get(original)!.required && !required.has(name)) fail('definition', `Field “${name}” menjadi wajib. Tambahkan operasi require.`)
  }
  const renames = Object.fromEntries([...current].flatMap(([original, name]) => name !== null && name !== original ? [[original, name]] : []))
  return errors.length ? { errors } : { plan: { operations, renames } }
}

function valueFits(field: Field, value: unknown): boolean {
  switch (field.type) {
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value)
    case 'boolean': return typeof value === 'boolean'
    case 'date': return isDate(value)
    case 'select': return typeof value === 'string' && field.options.includes(value)
    case 'image': case 'relation': return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    case 'gallery': case 'group': case 'repeater': case 'relations': return false
    case 'link': return safeUrl(value)
    case 'email': return isAddress(value)
    default: return typeof value === 'string'
  }
}

// An optional currency, then digits with optional thousands separators: "Rp 85.000", "85,000", "85000".
const DIGITS = /^(?:rp\.?|idr)?\s*(?:\d{1,3}(?:[.,\s]\d{3})+|\d+)$/i

/** Runs one converter. Returns the new value, or a message when the value cannot be read. */
export function convert(name: ConverterName, value: unknown, field: Field): { value: unknown } | { error: string } {
  const text = typeof value === 'string' ? value.trim() : value
  switch (name) {
    case 'digits': {
      if (typeof text !== 'string' || !DIGITS.test(text)) return { error: `“${String(value)}” bukan angka yang bisa dibaca.` }
      const number = Number(text.replace(/\D/g, ''))
      return Number.isSafeInteger(number) ? { value: number } : { error: `“${String(value)}” terlalu besar.` }
    }
    case 'text': case 'textarea':
      return { value: typeof value === 'boolean' ? (value ? 'ya' : 'tidak') : String(value) }
    case 'markdown':
      return { value: String(value).replace(/([\\`*_{}[\]()#+\-.!|<>~])/g, '\\$1') }
    case 'date': {
      if (isDate(text)) return { value: text }
      const match = typeof text === 'string' ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) : null
      const iso = match ? `${match[3]}-${match[2]!.padStart(2, '0')}-${match[1]!.padStart(2, '0')}` : null
      return iso && isDate(iso) ? { value: iso } : { error: `“${String(value)}” bukan tanggal (YYYY-MM-DD atau DD/MM/YYYY).` }
    }
    case 'boolean': {
      const key = String(text).toLowerCase()
      if (['ya', 'true', '1', 'yes'].includes(key)) return { value: true }
      if (['tidak', 'false', '0', 'no'].includes(key)) return { value: false }
      return { error: `“${String(value)}” bukan ya atau tidak.` }
    }
    case 'select':
      return field.type === 'select' && typeof text === 'string' && field.options.includes(text) ? { value: text } : { error: `“${String(value)}” bukan salah satu pilihan.` }
    case 'gallery':
      return typeof value === 'number' ? { value: [value] } : { error: `“${String(value)}” bukan gambar.` }
    case 'link':
      return safeUrl(text) ? { value: text } : { error: `“${String(value)}” bukan alamat yang bisa dipakai. Awali dengan https:// atau “/”.` }
    case 'email':
      return isAddress(text) ? { value: text } : { error: `“${String(value)}” bukan alamat email.` }
    case 'relations':
      return typeof value === 'number' ? { value: [value] } : { error: `“${String(value)}” bukan pilihan.` }
  }
}

export type ConversionFailure = { field: string; value: unknown; message: string }

/** Applies the operations to one revision's data, in order, in every row. Values that a converter cannot read are left out and reported by path. */
export function transform(data: EntryData, plan: Plan, after: Definition): { data: Record<string, unknown>; failures: ConversionFailure[] } {
  const out = structuredClone(data) as Record<string, unknown>
  const failures: ConversionFailure[] = []
  for (const operation of plan.operations) {
    const name = operation.op === 'rename' ? operation.from : operation.field
    for (const { holder, key, path } of holdersOf(out, name)) {
      if (operation.op === 'rename') {
        if (key in holder) { holder[operation.to.split('.').at(-1)!] = holder[key]; delete holder[key] }
      } else if (operation.op === 'remove') delete holder[key]
      else if (operation.op === 'changeType') {
        if (!(key in holder)) continue
        const result = convert(operation.convert, holder[key], fieldAt(after, operation.field)!)
        if ('error' in result) { failures.push({ field: path, value: holder[key], message: result.error }); delete holder[key] }
        else holder[key] = result.value
      } else if (operation.default !== undefined && (holder[key] === undefined || holder[key] === '')) holder[key] = operation.default
    }
  }
  return { data: out, failures }
}

/**
 * Template binding paths after renames: `entry.nama` and `item.nama` follow a renamed field, and so do paths into a
 * group or a row (`entry.ukuran.lebar`, `item.harga` inside the list of the rows).
 */
export function renameBindings(layout: Node, renames: Record<string, string>, { type = '', own = true }: { type?: string; own?: boolean } = {}): Node {
  /** The new names of `parts`, which are under the old path `prefix`. */
  const renamed = (prefix: string, parts: string[]) => parts.map((part, index) => {
    const old = prefix + parts.slice(0, index + 1).join('.')
    return Object.hasOwn(renames, old) ? renames[old]!.split('.').at(-1)! : part
  })
  /** `item` is where `item.*` is in the migrated type: '' for its entries, `varian.` for rows, null for something else. */
  const path = (value: string, item: string | null) => {
    const [scope, ...parts] = value.split('.')
    const prefix = scope === 'entry' ? (own ? '' : null) : scope === 'item' ? item : null
    return prefix === null ? value : [scope, ...renamed(prefix, parts)].join('.')
  }
  const walk = (node: Node, item: string | null): Node => {
    const source = node.type === 'list' || node.type === 'breadcrumb' ? node.bind?.items : undefined
    // A relation archive (`related.<type>.<field>`) lists another type: its items are renamed with that type's fields.
    const archive = source?.startsWith('related.') ? source.split('.') : null
    let inside = item
    if (archive) inside = archive[1] === type ? '' : null
    else if (source === 'entry.ancestors' || source === 'entry.children') inside = null
    else if (source?.startsWith('entry.')) inside = own ? `${source.slice(6)}.` : null
    else if (source?.startsWith('item.')) inside = item === null ? null : `${item}${source.slice(5)}.`
    const bind = node.bind && Object.fromEntries(Object.entries(node.bind).map(([key, value]) => [key, path(value, item)]))
    if (archive && inside !== null && Object.hasOwn(renames, archive[2]!)) bind!.items = `related.${type}.${renames[archive[2]!]}`
    return {
      ...node,
      ...(bind ? { bind } : {}),
      ...(node.when ? { when: path(node.when, item) } : {}),
      ...(node.children ? { children: node.children.map(child => walk(child, inside)) } : {}),
    }
  }
  return walk(layout, own ? '' : null)
}

// ---- What the API returns -------------------------------------------------------------------------------------------

export type MigrationStatus = 'draft' | 'activated'
export type MigrationSummary = { id: number; type: string; status: MigrationStatus; revision: number; baseSchemaVersion: number; activatedSchemaVersion: number | null; updatedAt: string }
export type Migration = MigrationSummary & {
  document: unknown
  activatedAt: string | null
  history: { revision: number; createdAt: string; createdBy: string | null }[]
}

export type ValueChange = { field: string; before: unknown; after: unknown }
export type RevisionPlan = { which: 'draft' | 'published' | 'both'; changes: ValueChange[] }
export type MigrationFailure = { entry: number | null; which?: 'draft' | 'published'; field?: string; template?: string; value?: unknown; message: string }
export type MigrationDryRun = {
  migration: number
  revision: number
  baseVersion: number
  /** Fingerprint of the state this dry run saw; activation refuses when it changed. */
  token: string
  changes: { kind: 'add' | 'remove' | 'change'; field?: string; message: string }[]
  entries: { id: number; title: string; revisions: RevisionPlan[] }[]
  templates: { id: string; source: 'renamed' | 'document' | 'unchanged' }[]
  failures: MigrationFailure[]
  limit: number
}

/** The converter from one field type to another, if there is one. */
export const converterFor = (from: FieldType, to: FieldType) =>
  (Object.keys(CONVERTERS) as ConverterName[]).find(name => CONVERTERS[name].to === to && (CONVERTERS[name].from as readonly string[]).includes(from))
