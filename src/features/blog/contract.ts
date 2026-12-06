// The blog's shapes and field rules (docs/blog/SPEC.md §1). Shared by the Worker, the Durable Object, the admin, and
// the MCP tools: no React, Hono, or database imports. Checks that need the database (slug taken, category exists)
// live in server.ts.

export type PostStatus = 'draft' | 'published'
/** What the admin shows: a published post whose `published_at` is still ahead is scheduled. */
export type PostState = 'draft' | 'scheduled' | 'published'

export type Post = {
  id: number
  title: string
  slug: string
  excerpt: string
  body: string
  cover_id: number | null
  cover_alt: string
  category_id: number | null
  tags: string[]
  status: PostStatus
  state: PostState
  published_at: string | null
  created_at: string
  updated_at: string
}

export type PostSummary = Pick<Post, 'id' | 'title' | 'slug' | 'status' | 'state' | 'category_id' | 'published_at' | 'updated_at'>
export type PostStats = { published: number; scheduled: number; draft: number; drafts: Pick<Post, 'id' | 'title' | 'updated_at'>[] }

/** What a save sends. An empty `slug` asks for one made from the title. */
export type PostInput = {
  title: string
  slug: string
  excerpt: string
  body: string
  cover_id: number | null
  cover_alt: string
  category_id: number | null
  tags: string[]
}

export type Category = { id: number; name: string; slug: string; description: string; post_count: number }
export type CategoryInput = { name: string; slug: string; description: string }
export type Tag = { id: number; name: string; slug: string; post_count: number }

/** Field errors keyed by field name. */
export type FieldErrors = Record<string, string>

export const LIMITS = {
  title: 200,
  slug: 160,
  excerpt: 300,
  body: 100_000,
  alt: 200,
  tags: 10,
  tag: 40,
  category: 80,
  description: 300,
  summary: 160,
} as const

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** SQL for "now" in the format every instant is stored in. String comparison of these values orders them by time. */
export const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
/** The visibility rule (SPEC §1) for a table alias: published, and `published_at` not in the future. */
export const visibleSql = (alias: string) => `${alias}.status = 'published' AND ${alias}.published_at <= ${NOW_SQL}`

/** Suggests a slug from a title: lowercase ASCII words joined by hyphens. */
export function slugify(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, LIMITS.slug).replace(/-+$/, '')
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const format = (n: number) => n.toLocaleString('id-ID')
const tooLong = (label: string, max: number, length: number) => `${label} paling panjang ${format(max)} karakter (sekarang ${format(length)}).`

/** A positive integer from a path or query parameter, or null. */
export function idParam(value: string | undefined | null): number | null {
  if (!value || !/^[1-9]\d{0,15}$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) ? id : null
}

function optionalString(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value.trim() : null
}

/** Tag names from a save: trimmed, empty ones dropped, duplicates (ignoring case) dropped. */
function tagNames(value: unknown, errors: FieldErrors): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== 'string')) { errors.tags = 'Tag harus daftar teks.'; return [] }
  const seen = new Set<string>()
  const tags: string[] = []
  for (const raw of value as string[]) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    tags.push(name)
  }
  if (tags.length > LIMITS.tags) errors.tags = `Paling banyak ${LIMITS.tags} tag.`
  else {
    const long = tags.find((tag) => tag.length > LIMITS.tag)
    if (long) errors.tags = `Tag “${long.slice(0, 20)}…” paling panjang ${LIMITS.tag} karakter.`
    else if (tags.some((tag) => !slugify(tag))) errors.tags = 'Nama tag harus mengandung huruf atau angka.'
  }
  return tags
}

/** Checks a post save. Field errors are Indonesian and keyed by field. */
export function parsePostInput(value: unknown): { input: PostInput } | { errors: FieldErrors } {
  if (!isObject(value)) return { errors: { body: 'Kirim data artikel sebagai objek JSON.' } }
  const errors: FieldErrors = {}
  const title = optionalString(value.title)
  const slug = optionalString(value.slug)
  const excerpt = optionalString(value.excerpt)
  const body = typeof value.body === 'string' ? value.body.replace(/\s+$/, '') : null
  const coverAlt = optionalString(value.cover_alt)
  const cover = value.cover_id ?? null
  const category = value.category_id ?? null

  if (title === null || !title) errors.title = 'Judul wajib diisi.'
  else if (title.length > LIMITS.title) errors.title = tooLong('Judul', LIMITS.title, title.length)
  if (slug === null) errors.slug = 'Slug harus berupa teks.'
  else if (slug && (slug.length > LIMITS.slug || !SLUG.test(slug))) errors.slug = `Slug hanya huruf kecil, angka, dan tanda hubung, paling panjang ${LIMITS.slug} karakter.`
  if (excerpt === null) errors.excerpt = 'Ringkasan harus berupa teks.'
  else if (excerpt.length > LIMITS.excerpt) errors.excerpt = tooLong('Ringkasan', LIMITS.excerpt, excerpt.length)
  if (body === null || !body.trim()) errors.body = 'Isi artikel wajib diisi.'
  else if (body.length > LIMITS.body) errors.body = tooLong('Isi artikel', LIMITS.body, body.length)
  if (cover !== null && !isId(cover)) errors.cover_id = 'Sampul harus ID media.'
  if (coverAlt === null) errors.cover_alt = 'Teks alternatif sampul harus berupa teks.'
  else if (coverAlt.length > LIMITS.alt) errors.cover_alt = tooLong('Teks alternatif sampul', LIMITS.alt, coverAlt.length)
  if (category !== null && !isId(category)) errors.category_id = 'Kategori harus ID kategori.'
  const tags = tagNames(value.tags, errors)

  if (Object.keys(errors).length) return { errors }
  return {
    input: {
      title: title!, slug: slug!, excerpt: excerpt!, body: body!,
      cover_id: cover as number | null, cover_alt: cover === null ? '' : coverAlt!,
      category_id: category as number | null, tags,
    },
  }
}

export function parseCategoryInput(value: unknown): { input: CategoryInput } | { errors: FieldErrors } {
  if (!isObject(value)) return { errors: { name: 'Kirim data kategori sebagai objek JSON.' } }
  const errors: FieldErrors = {}
  const name = optionalString(value.name)
  const slug = optionalString(value.slug)
  const description = optionalString(value.description)
  if (name === null || !name) errors.name = 'Nama kategori wajib diisi.'
  else if (name.length > LIMITS.category) errors.name = tooLong('Nama kategori', LIMITS.category, name.length)
  else if (!slug && !slugify(name)) errors.name = 'Nama kategori harus mengandung huruf atau angka.'
  if (slug === null) errors.slug = 'Slug harus berupa teks.'
  else if (slug && (slug.length > LIMITS.slug || !SLUG.test(slug))) errors.slug = `Slug hanya huruf kecil, angka, dan tanda hubung, paling panjang ${LIMITS.slug} karakter.`
  if (description === null) errors.description = 'Deskripsi harus berupa teks.'
  else if (description.length > LIMITS.description) errors.description = tooLong('Deskripsi', LIMITS.description, description.length)
  if (Object.keys(errors).length) return { errors }
  return { input: { name: name!, slug: slug!, description: description! } }
}

export function parseTagInput(value: unknown): { input: { name: string; slug: string } } | { errors: FieldErrors } {
  if (!isObject(value)) return { errors: { name: 'Kirim data tag sebagai objek JSON.' } }
  const errors: FieldErrors = {}
  const name = typeof value.name === 'string' ? value.name.trim().replace(/\s+/g, ' ') : ''
  const slug = optionalString(value.slug)
  if (!name) errors.name = 'Nama tag wajib diisi.'
  else if (name.length > LIMITS.tag) errors.name = tooLong('Nama tag', LIMITS.tag, name.length)
  else if (!slug && !slugify(name)) errors.name = 'Nama tag harus mengandung huruf atau angka.'
  if (slug === null) errors.slug = 'Slug harus berupa teks.'
  else if (slug && (slug.length > LIMITS.slug || !SLUG.test(slug))) errors.slug = `Slug hanya huruf kecil, angka, dan tanda hubung, paling panjang ${LIMITS.slug} karakter.`
  if (Object.keys(errors).length) return { errors }
  return { input: { name, slug: slug! } }
}

/** An instant as stored: ISO 8601 in UTC with milliseconds. Null for anything that is not a date. */
export function toInstant(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** The body of a publish: the `updated_at` the writer read, and an optional `published_at` (schedule or back-date). */
export function parsePublish(value: unknown): { expected: string; publishedAt: string | null } | { errors: FieldErrors } {
  if (!isObject(value) || typeof value.updated_at !== 'string') return { errors: { updated_at: 'Kirim updated_at dari versi yang sedang dibuka.' } }
  if (value.published_at === undefined || value.published_at === null || value.published_at === '') return { expected: value.updated_at, publishedAt: null }
  const publishedAt = toInstant(value.published_at)
  if (!publishedAt) return { errors: { published_at: 'Tanggal terbit harus waktu yang valid (ISO 8601 dengan zona waktu).' } }
  return { expected: value.updated_at, publishedAt }
}

// Plain text from Markdown, for lists, the meta description, and search snippets.

/** Plain text of Markdown: marks removed, whitespace folded, cut at a word when longer than `limit`. */
export function plainText(source: string, limit = Infinity): string {
  const text = source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= limit) return text
  const cut = text.slice(0, limit - 1)
  const at = cut.lastIndexOf(' ')
  return `${(at > limit * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`
}

/** The summary of a post (SPEC §1 `excerpt`): the excerpt, or the first paragraph of the body cut to 160 characters. */
export function summaryOf(excerpt: string, body: string): string {
  if (excerpt) return excerpt
  const paragraph = body.split(/\n\s*\n/).map((block) => plainText(block)).find((text) => text.length > 0) ?? ''
  return plainText(paragraph, LIMITS.summary)
}

/** Minutes to read at 200 words a minute, at least 1. */
export function readingMinutes(body: string): number {
  const words = plainText(body).split(' ').filter(Boolean).length
  return Math.max(1, Math.round(words / 200))
}

// Time zones (SPEC "Time"): Indonesia's three zones have fixed offsets and no daylight saving.

export const TIME_ZONES = {
  'Asia/Jakarta': { label: 'WIB', offset: 7 },
  'Asia/Makassar': { label: 'WITA', offset: 8 },
  'Asia/Jayapura': { label: 'WIT', offset: 9 },
} as const
export type TimeZone = keyof typeof TIME_ZONES
export const DEFAULT_TIME_ZONE: TimeZone = 'Asia/Jakarta'

const zoneOf = (timeZone: string) => TIME_ZONES[timeZone as TimeZone] ?? TIME_ZONES[DEFAULT_TIME_ZONE]

/** `YYYY-MM-DDTHH:MM` wall-clock time in the zone, for a `datetime-local` input. */
export function toLocalInput(instant: string, timeZone: string): string {
  const shifted = new Date(new Date(instant).getTime() + zoneOf(timeZone).offset * 3_600_000)
  return shifted.toISOString().slice(0, 16)
}

/** A `datetime-local` value in the zone back to an instant, or null when it is not a time. */
export function fromLocalInput(local: string, timeZone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null
  const offset = zoneOf(timeZone).offset
  return toInstant(`${local}:00+${String(offset).padStart(2, '0')}:00`)
}

/** Year and month (1–12) of an instant in the zone. */
export function monthOf(instant: string, timeZone: string): { year: number; month: number } {
  const local = toLocalInput(instant, timeZone)
  return { year: Number(local.slice(0, 4)), month: Number(local.slice(5, 7)) }
}

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'] as const

/** "6 Desember 2026" in the zone. */
export function formatDate(instant: string, timeZone: string): string {
  const local = toLocalInput(instant, timeZone)
  return `${Number(local.slice(8, 10))} ${MONTHS[Number(local.slice(5, 7)) - 1]} ${local.slice(0, 4)}`
}

/** "6 Desember 2026, 14.30 WIB" in the zone. */
export function formatDateTime(instant: string, timeZone: string): string {
  const local = toLocalInput(instant, timeZone)
  return `${formatDate(instant, timeZone)}, ${local.slice(11, 13)}.${local.slice(14, 16)} ${zoneOf(timeZone).label}`
}

export const STATE_LABELS: Record<PostState, string> = { draft: 'Draf', scheduled: 'Terjadwal', published: 'Terbit' }
