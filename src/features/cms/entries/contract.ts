// Entries of a content type (docs/cms/SPEC.md §1 and §2). Pure: shared by the Durable Object, and later by the generated
// form and the MCP tools. Checks that need the database (relation targets, slug scope, parents) live in server.ts.
import { LIMITS, isDate, isShown, maxLengthOf, type Definition } from '@/features/cms/content-types/contract'

export type EntryData = Record<string, string | number | boolean>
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
/** Field errors keyed by field name, or `slug`, `parent`, and `data` for the revision as a whole. */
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

/**
 * Checks custom data against a definition. Empty values (missing, null, or '') are dropped. Relation values must be
 * entry IDs and image values media IDs; the Durable Object checks that they exist.
 */
export function parseEntryData(definition: Definition, value: Record<string, unknown>): { data: EntryData } | { errors: FieldErrors } {
  const errors: FieldErrors = {}
  const data: EntryData = {}
  const known = new Set(definition.fields.map(field => field.name))
  for (const key of Object.keys(value)) if (!known.has(key)) errors[key] = `Ada isian yang sudah tidak dipakai di ${definition.label}. Muat ulang halaman ini, lalu coba lagi.`

  for (const field of definition.fields) {
    const raw = value[field.name]
    if (raw === undefined || raw === null || raw === '') {
      // A hidden field is not required. Its value, when it has one, is kept and checked like any other.
      if (field.required && isShown(field, value)) errors[field.name] = `${field.label} wajib diisi.`
      continue
    }
    let error: string | undefined
    switch (field.type) {
      case 'text':
      case 'textarea':
      case 'markdown': {
        const max = maxLengthOf(field)
        if (typeof raw !== 'string') error = `${field.label} harus berupa teks.`
        else if (raw.length > max) error = `${field.label} paling panjang ${format(max)} karakter (sekarang ${format(raw.length)}).`
        break
      }
      case 'integer':
        if (!Number.isSafeInteger(raw)) error = `${field.label} harus bilangan bulat.`
        else if (field.min !== undefined && (raw as number) < field.min) error = `${field.label} paling kecil ${format(field.min)}.`
        else if (field.max !== undefined && (raw as number) > field.max) error = `${field.label} paling besar ${format(field.max)}.`
        break
      case 'boolean':
        if (typeof raw !== 'boolean') error = `${field.label} harus ya atau tidak.`
        break
      case 'date':
        if (!isDate(raw)) error = `${field.label} harus tanggal yang valid (YYYY-MM-DD).`
        break
      case 'select':
        if (typeof raw !== 'string' || !field.options.includes(raw)) error = `${field.label} harus salah satu dari: ${field.options.join(', ')}.`
        break
      case 'relation':
        if (!isId(raw)) error = `${field.label} harus ID entri.`
        break
      case 'image':
        if (!isId(raw)) error = `${field.label} harus ID media.`
        break
    }
    if (error) errors[field.name] = error
    else data[field.name] = raw as string | number | boolean
  }
  if (Object.keys(errors).length) return { errors }
  if (new TextEncoder().encode(JSON.stringify(data)).length > LIMITS.revisionBytes) {
    return { errors: { data: `Isi konten ini melebihi ${format(LIMITS.revisionBytes / 1024)} KB.` } }
  }
  return { data }
}
