// Entries of a content type (docs/cms/SPEC.md §1 and §2). Pure: shared by the Durable Object, and later by the generated
// form and the MCP tools. Checks that need the database (relation targets, slug scope, parents) live in server.ts.
import { LIMITS, isDate, isShown, maxLengthOf, rowWord, safeUrl, type Definition, type Field } from '@/features/cms/content-types/contract'
import { isAddress } from '@/features/mail/contract'

/** A stored value: one of the plain ones, pictures of a gallery, a group, or the rows of a repeated field. */
export type FieldValue = string | number | boolean | number[] | EntryData | EntryData[]
export type EntryData = { [name: string]: FieldValue }
export type EntryStatus = 'draft' | 'published' | 'changed'
export type RevisionAction = 'save' | 'restore' | 'clear' | 'migrate'

/** One revision: the working draft, the published one, or history. `parent` is an entry ID (hierarchical types). */
export type EntryRevision = {
  revision: number
  schemaVersion: number
  slug: string
  parent: number | null
  data: EntryData
  /** What search engines and link previews get; null leaves it to the entry's first public text and image. */
  seo: Seo | null
  action: RevisionAction
  createdAt: string
  createdBy: string | null
}
export type Entry = {
  id: number
  type: string
  status: EntryStatus
  revision: number
  publishedRevision: number | null
  /** The publication date: when it was first published. Unpublishing keeps it; `status` says whether it is live. */
  publishedAt: string | null
  createdAt: string
  updatedAt: string
  draft: EntryRevision
  published: EntryRevision | null
  history: Omit<EntryRevision, 'slug' | 'parent' | 'data' | 'seo'>[]
}
export type EntrySummary = {
  id: number
  title: string | null
  slug: string
  parent: number | null
  status: EntryStatus
  revision: number
  publishedAt: string | null
  updatedAt: string
}

/** What a save sends. An empty `slug` asks Ruang to suggest one from the title field. */
/** `seo` left out keeps what the draft has. */
export type EntryInput = { slug: string; parent: number | null; data: Record<string, unknown>; seo?: Seo }
/** The "Di mesin pencari" settings of one revision (SPEC §7.3). `hidden` keeps the page out of search engines. */
export type Seo = { description?: string; image?: number; hidden?: boolean }
export const SEO_DESCRIPTION_MAX = 160
/** The share image counts as a use of its media under this name, which no field can take. */
export const SEO_FIELD = '_seo'
export const SEO_IMAGE_LABEL = 'Gambar saat dibagikan'
/** Field errors keyed by field name or path in rows, or `slug`, `parent`, and `data` for the revision as a whole. */
export type FieldErrors = Record<string, string>

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const SLUG_MAX = 160
/** First path segments the starter and its plugins serve. A root entry cannot take them as its slug. */
export const RESERVED_SEGMENTS = ['admin', 'api', 'app', 'assets', 'login', 'mcp', 'media', 'notes', 'oauth', 'setup'] as const

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

/** Reads the body of a save. Returns null when its shape is wrong; field rules are checked by the Durable Object. */
export function parseEntryInput(value: unknown): EntryInput | null {
  if (!isObject(value) || !isObject(value.data)) return null
  const slug = value.slug ?? ''
  const parent = value.parent ?? null
  if (typeof slug !== 'string' || (parent !== null && !isId(parent))) return null
  const input: EntryInput = { slug: slug.trim(), parent, data: value.data }
  if (value.seo !== undefined) {
    const seo = parseSeo(value.seo)
    if (!seo) return null
    input.seo = seo
  }
  return input
}

/** Reads the search settings of a save, without empty values. Their rules are checked by the Durable Object. */
function parseSeo(value: unknown): Seo | null {
  if (value === null) return {}
  if (!isObject(value)) return null
  const { description = '', image = null, hidden = false } = value
  if (typeof description !== 'string' || (image !== null && !isId(image)) || typeof hidden !== 'boolean') return null
  return { ...(description.trim() ? { description: description.trim() } : {}), ...(image !== null ? { image } : {}), ...(hidden ? { hidden } : {}) }
}

export const isRevision = isId

/** Suggests a slug from a title: lowercase ASCII words joined by hyphens. */
export function slugify(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, SLUG_MAX).replace(/-+$/, '')
}

const format = (n: number) => n.toLocaleString('id-ID')

/** What is wrong with one plain value, or nothing. The message starts with the field's label. */
function problem(field: Field, raw: unknown): string | undefined {
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'markdown': {
      const max = maxLengthOf(field)
      if (typeof raw !== 'string') return `${field.label} harus berupa teks.`
      return raw.length > max ? `${field.label} paling panjang ${format(max)} karakter (sekarang ${format(raw.length)}).` : undefined
    }
    case 'integer':
      if (!Number.isSafeInteger(raw)) return `${field.label} harus bilangan bulat.`
      if (field.min !== undefined && (raw as number) < field.min) return `${field.label} paling kecil ${format(field.min)}.`
      return field.max !== undefined && (raw as number) > field.max ? `${field.label} paling besar ${format(field.max)}.` : undefined
    case 'boolean':
      return typeof raw === 'boolean' ? undefined : `${field.label} harus ya atau tidak.`
    case 'date':
      return isDate(raw) ? undefined : `${field.label} harus tanggal yang valid (YYYY-MM-DD).`
    case 'select':
      return typeof raw === 'string' && field.options.includes(raw) ? undefined : `${field.label} harus salah satu dari: ${field.options.join(', ')}.`
    case 'link':
      return safeUrl(raw) ? undefined : `${field.label}: alamat harus diawali https:// atau “/”.`
    case 'email':
      return isAddress(raw) ? undefined : `${field.label}: alamat email belum lengkap.`
    case 'relation':
      return isId(raw) ? undefined : `${field.label} harus ID entri.`
    case 'image':
      return isId(raw) ? undefined : `${field.label} harus ID media.`
  }
}

/** Nothing typed: no value, an untouched switch, or a group of such. A row that was added counts. */
function blank(value: unknown): boolean {
  if (value === undefined || value === null || value === '' || value === false) return true
  return Array.isArray(value) ? !value.length : isObject(value) && Object.values(value).every(blank)
}

/** Where the values being read are: `path` and `prefix` name a row; `lenient` asks for nothing required. */
type Place = { path: string; prefix: string; lenient: boolean }

function parseFields(fields: Field[], value: Record<string, unknown>, at: Place, errors: FieldErrors, label: string): EntryData {
  const data: EntryData = {}
  const known = new Set(fields.map(field => field.name))
  for (const key of Object.keys(value)) if (!known.has(key)) errors[at.path + key] = `Ada isian yang sudah tidak dipakai di ${label}. Muat ulang halaman ini, lalu coba lagi.`

  for (const field of fields) {
    // Spaces around a pasted address are not part of it.
    const typed = value[field.name]
    const raw = (field.type === 'link' || field.type === 'email') && typeof typed === 'string' ? typed.trim() : typed
    const path = at.path + field.name
    const named = `${at.prefix}${field.label}`
    // A hidden field is not required. Its value, when it has one, is kept and checked like any other.
    const lenient = at.lenient || !isShown(field, value)
    const list = field.type === 'gallery' || field.type === 'repeater' || field.type === 'relations'
    if (raw === undefined || raw === null || raw === '' || (list && Array.isArray(raw) && !raw.length)) {
      if (field.required && !lenient) errors[path] = field.type === 'repeater' ? `${named}: tambahkan paling sedikit satu ${rowWord(field).toLowerCase()}.` : `${named} wajib diisi.`
      continue
    }
    if (field.type === 'group') {
      if (!isObject(raw)) { errors[path] = `${named} harus berupa kelompok isian.`; continue }
      // A group left empty asks nothing, unless it is required itself.
      const empty = blank(raw)
      const before = Object.keys(errors).length
      const inner = parseFields(field.fields, raw, { path: `${path}.`, prefix: `${named}: `, lenient: lenient || (empty && !field.required) }, errors, label)
      if (empty && field.required && !lenient && Object.keys(errors).length === before) errors[path] = `${named} wajib diisi.`
      if (Object.keys(inner).length) data[field.name] = inner
    } else if (field.type === 'repeater') {
      if (!Array.isArray(raw)) errors[path] = `${named} harus berupa daftar baris.`
      else if (raw.length > LIMITS.rows) errors[path] = `${named} paling banyak ${LIMITS.rows} baris (sekarang ${format(raw.length)}).`
      else data[field.name] = raw.map((row, index) => {
        const prefix = `${at.prefix}${rowWord(field)} ${index + 1}: `
        if (isObject(row)) return parseFields(field.fields, row, { path: `${path}.${index}.`, prefix, lenient }, errors, label)
        errors[`${path}.${index}`] = `${prefix}baris harus berupa isian.`
        return {}
      })
    } else if (field.type === 'relations') {
      if (!Array.isArray(raw) || !raw.every(isId)) errors[path] = `${named} harus berupa daftar ID entri.`
      else if (raw.length > LIMITS.rows) errors[path] = `${named} paling banyak ${LIMITS.rows} pilihan (sekarang ${format(raw.length)}).`
      else if (new Set(raw).size !== raw.length) errors[path] = `${named}: satu isi dipilih dua kali.`
      else data[field.name] = raw as number[]
    } else if (field.type === 'gallery') {
      if (!Array.isArray(raw)) errors[path] = `${named} harus berupa daftar gambar.`
      else if (raw.length > LIMITS.rows) errors[path] = `${named} paling banyak ${LIMITS.rows} gambar (sekarang ${format(raw.length)}).`
      else {
        raw.forEach((id, index) => { if (!isId(id)) errors[`${path}.${index}`] = `${named}: gambar ${index + 1} harus ID media.` })
        data[field.name] = raw as number[]
      }
    } else {
      const error = problem(field, raw)
      if (error) errors[path] = at.prefix + error
      else data[field.name] = raw as string | number | boolean
    }
  }
  return data
}

/**
 * Checks custom data against a definition. Empty values (missing, null, '', or an empty list or group) are dropped;
 * rows stay, also empty ones, so that a row keeps its number. Errors are keyed by path (`varian.1.harga`) and name the
 * row. Relation values must be entry IDs and image values media IDs; the Durable Object checks that they exist.
 */
export function parseEntryData(definition: Definition, value: Record<string, unknown>): { data: EntryData } | { errors: FieldErrors } {
  const errors: FieldErrors = {}
  const data = parseFields(definition.fields, value, { path: '', prefix: '', lenient: false }, errors, definition.label)
  if (Object.keys(errors).length) return { errors }
  if (new TextEncoder().encode(JSON.stringify(data)).length > LIMITS.revisionBytes) {
    return { errors: { data: `Isi konten ini melebihi ${format(LIMITS.revisionBytes / 1024)} KB.` } }
  }
  return { data }
}
