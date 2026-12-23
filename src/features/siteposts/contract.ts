// Shared by client and server: no React, Hono, or database imports.
// Posts and pages of a WordPress site (SPEC section 14): what the connector's `posts`, `post_terms`, and `post_change` commands take
// and answer (wordpress/jagawp-connector/includes/posts.php). The Worker checks both what it sends and what a site answers: a site
// is outside the trust boundary.
import { SITE_MESSAGES } from '@/features/sites/contract'

export type PostType = 'post' | 'page'
export type PostStatus = 'publish' | 'future' | 'draft' | 'pending' | 'private' | 'trash'
export const POST_TYPES: Record<PostType, string> = { post: 'Pos', page: 'Halaman' }
export const POST_STATUSES: Record<PostStatus, string> = {
  publish: 'Terbit', future: 'Terjadwal', draft: 'Draf', pending: 'Menunggu tinjauan', private: 'Privat', trash: 'Sampah',
}
/** What a post can be set to by hand; scheduling and the trash have their own actions. */
export const SETTABLE = ['publish', 'draft', 'pending', 'private'] as const satisfies PostStatus[]
export type SettableStatus = typeof SETTABLE[number]
/** What the site uses a page for; such a page can be neither trashed nor hidden here. */
export type PostSpecial = 'front' | 'posts' | 'privacy'
export const POST_SPECIAL: Record<PostSpecial, string> = { front: 'halaman depan', posts: 'halaman pos', privacy: 'halaman kebijakan privasi' }

export const POST_LIMITS = { title: 300, slug: 200, search: 100, categories: 100, bulk: 20, perPage: 20, pages: 1000 } as const

export const POST_MESSAGES = {
  badQuery: 'Pencarian, filter, atau halaman pos tidak valid.',
  badChange: 'Pilih pos dan perubahannya.',
  badTitle: 'Isi judul, maksimal 300 karakter.',
  badSlug: 'Isi slug, maksimal 200 karakter.',
  noCategories: 'Pilih minimal satu kategori.',
  tooMany: 'Pilih maksimal 20 pos.',
  tooManyResults: 'Terlalu banyak hasil. Persempit pencarian.',
  restoring: 'Situs sedang dipulihkan dari backup. Coba lagi setelah selesai.',
  changed: 'Pos ini sudah berubah di WordPress. Daftar dimuat ulang.',
  noPermission: 'Pengguna login tidak boleh melakukan ini di WordPress.',
  inTrash: 'Pos ini ada di tempat sampah. Kembalikan dulu.',
  notTrash: 'Pos ini tidak ada di tempat sampah.',
  noTrash: 'Situs ini tidak memakai tempat sampah, jadi pos akan terhapus permanen. Hapus dari WordPress.',
  noSchedule: 'Hanya draf, pos yang menunggu tinjauan, dan pos terjadwal yang bisa dijadwalkan.',
  pageCategories: 'Halaman tidak punya kategori.',
  notDone: 'Belum dikerjakan: waktu habis.',
  failed: 'Situs tidak bisa mengubah pos ini.',
  cache: 'Cache situs atau CDN bisa menampilkan versi lama beberapa saat.',
  cron: 'WP-Cron situs ini tampaknya tidak berjalan, jadi pos terjadwal bisa terlambat terbit.',
} as const

const REFUSALS: Record<string, string> = {
  no_post: SITE_MESSAGES.noPost, no_category: SITE_MESSAGES.noCategory,
  changed: POST_MESSAGES.changed, no_permission: POST_MESSAGES.noPermission, in_trash: POST_MESSAGES.inTrash, not_trash: POST_MESSAGES.notTrash,
  no_trash: POST_MESSAGES.noTrash, no_schedule: POST_MESSAGES.noSchedule, no_categories: POST_MESSAGES.pageCategories, time: POST_MESSAGES.notDone,
}
/** Why the site did not change one post, by the connector's code; `message` is a name or WordPress's own words. */
export function postRefusal(code: string, message: string): string {
  const words = message.replace(/\s+/g, ' ').trim()
  if (code === 'locked') return `Sedang diedit oleh ${words || '?'} di WordPress. Coba lagi setelah editornya ditutup.`
  if (code.startsWith('special_') && code.slice(8) in POST_SPECIAL) return `Halaman ini dipakai situs sebagai ${POST_SPECIAL[code.slice(8) as PostSpecial]}. Ubah dulu di WordPress.`
  if (code === 'manage_failed') return words ? `Tindakan gagal di situs: ${words}` : POST_MESSAGES.failed
  return Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : POST_MESSAGES.failed
}

export type PostTerm = { id: number; name: string }
/** A category of the site; `parent` is its parent's name, to tell two of the same name apart. */
export type PostCategory = PostTerm & { parent: string | null }
/**
 * A post as the site lists it. `date` is a time on the site's clock, without a zone. `editing` is who has it open in the WordPress
 * editor. `late`: scheduled, and more than 5 minutes past its time. `rev` is a fingerprint that goes back with a change.
 */
export type Post = {
  id: number; type: PostType; title: string; slug: string; status: PostStatus; date: string; author: string
  categories: PostTerm[]; tags: string[]; password: boolean; sticky: boolean; editing: string | null; late: boolean
  special: PostSpecial | null; link: string | null; rev: string
}
/** `next`: there is another page. `timezone` and `now` are the site's clock; `trash_days` 0 means the site has no trash. */
export type PostList = {
  posts: Post[]; next: boolean; counts: Record<PostType, Record<PostStatus, number>>
  timezone: string; now: string; trash_days: number; cron_late: boolean
}
export type PostsQuery = { type: PostType | ''; status: PostStatus | ''; category: number; search: string; page: number }

/** Characters, as PHP's `mb_strlen` counts them. */
const chars = (text: string) => [...text].length
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value : null
const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null

/** The list's query string: all optional. */
export function parsePostsQuery(get: (name: string) => string | null): PostsQuery | { error: string } {
  const type = get('type') ?? '', status = get('status') ?? '', category = get('category') || '0', search = (get('search') ?? '').trim(), page = get('page') ?? '1'
  if ((type && !Object.hasOwn(POST_TYPES, type)) || (status && !Object.hasOwn(POST_STATUSES, status)) || !/^(0|[1-9]\d{0,14})$/.test(category)
    || chars(search) > POST_LIMITS.search || !/^[1-9]\d{0,8}$/.test(page)) return { error: POST_MESSAGES.badQuery }
  if (Number(page) > POST_LIMITS.pages) return { error: POST_MESSAGES.tooManyResults }
  return { type: type as PostType | '', status: status as PostStatus | '', category: Number(category), search, page: Number(page) }
}

const parseTerm = (value: unknown): PostTerm | null => {
  const v = record(value), name = text(v?.name, 1000)
  return v && isId(v.id) && name !== null ? { id: v.id, name } : null
}
const WALL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/

export function parsePost(value: unknown): Post | null {
  const v = record(value)
  if (!v || !isId(v.id) || !Object.hasOwn(POST_TYPES, String(v.type)) || !Object.hasOwn(POST_STATUSES, String(v.status))) return null
  const title = text(v.title, 1200), slug = text(v.slug, 1000), date = text(v.date, 19), author = text(v.author, 500), rev = text(v.rev, 32)
  if (title === null || slug === null || !date || !WALL.test(date) || author === null || !rev || !/^[a-f0-9]{32}$/.test(rev)) return null
  if (!Array.isArray(v.categories) || v.categories.length > 1000 || !Array.isArray(v.tags) || v.tags.length > 1000) return null
  const categories = v.categories.map(parseTerm), tags = v.tags.map(tag => text(tag, 1000))
  if (categories.includes(null) || tags.includes(null)) return null
  const special = typeof v.special === 'string' && Object.hasOwn(POST_SPECIAL, v.special) ? v.special as PostSpecial : null
  // The link becomes an href: a web address only.
  const link = text(v.link, 2000)
  return {
    id: v.id, type: v.type as PostType, title, slug, status: v.status as PostStatus, date, author, categories: categories as PostTerm[], tags: tags as string[],
    password: v.password === true, sticky: v.sticky === true, editing: text(v.editing, 500), late: v.late === true, special,
    link: link && /^https?:\/\//i.test(link) ? link : null, rev,
  }
}

/** A page of posts as the connector answers it; null when anything is malformed. */
export function parsePostList(value: unknown): PostList | null {
  const v = record(value), counts = record(v?.counts)
  if (!v || !counts || !Array.isArray(v.posts) || v.posts.length > POST_LIMITS.perPage || typeof v.next !== 'boolean') return null
  const posts = v.posts.map(parsePost), timezone = text(v.timezone, 60), now = text(v.now, 19)
  if (posts.includes(null) || !timezone || !now || !WALL.test(now) || !Number.isSafeInteger(v.trash_days)) return null
  const count = (type: PostType) => Object.fromEntries((Object.keys(POST_STATUSES) as PostStatus[]).map(status => {
    const n = record(counts[type])?.[status]
    return [status, Number.isSafeInteger(n) && (n as number) > 0 ? n as number : 0]
  })) as Record<PostStatus, number>
  return { posts: posts as Post[], next: v.next, counts: { post: count('post'), page: count('page') }, timezone, now, trash_days: Math.max(0, v.trash_days as number), cron_late: v.cron_late === true }
}

export function parsePostCategories(value: unknown): PostCategory[] | null {
  const list = record(value)?.categories
  if (!Array.isArray(list) || list.length > 50) return null
  const terms = list.map(item => { const term = parseTerm(item); return term && { ...term, parent: text(record(item)?.parent, 1000) } })
  return terms.includes(null) ? null : terms as PostCategory[]
}

/** The posts a change is for: `title` is only for the activity log, when the site gives no answer. */
export type PostItem = { id: number; rev: string; title: string }
export type PostEdit = { title?: string; slug?: string; categories?: number[]; status?: SettableStatus }
/** One change of 1 to 20 posts. Title, slug, categories, and a schedule are for one post; `at` is a time on the site's clock (`2026-12-31T08:00`). */
export type PostChange = { items: PostItem[] } & (
  | { op: 'edit' } & PostEdit
  | { op: 'schedule'; at: string }
  | { op: 'add_category'; category: number }
  | { op: 'trash' | 'restore' | 'delete' }
)
export type PostOp = PostChange['op']

export function parsePostChange(value: unknown): PostChange | { error: string } {
  const v = record(value), bad = { error: POST_MESSAGES.badChange }
  if (!v || !Array.isArray(v.items) || !v.items.length) return bad
  if (v.items.length > POST_LIMITS.bulk) return { error: POST_MESSAGES.tooMany }
  const items: PostItem[] = []
  for (const item of v.items.map(record)) {
    if (!item || !isId(item.id) || typeof item.rev !== 'string' || !/^[a-f0-9]{32}$/.test(item.rev) || items.some(other => other.id === item.id)) return bad
    items.push({ id: item.id, rev: item.rev, title: typeof item.title === 'string' ? item.title.slice(0, 1200) : '' })
  }
  switch (v.op) {
    case 'trash': case 'restore': case 'delete': return { op: v.op, items }
    case 'add_category': return isId(v.category) ? { op: 'add_category', items, category: v.category } : { error: POST_MESSAGES.noCategories }
    case 'schedule': return items.length === 1 && typeof v.at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v.at) ? { op: 'schedule', items, at: v.at } : bad
    case 'edit': break
    default: return bad
  }
  const edit: PostEdit = {}
  if (items.length > 1 && (v.title !== undefined || v.slug !== undefined || v.categories !== undefined)) return bad
  if (v.title !== undefined) {
    const title = typeof v.title === 'string' ? v.title.trim() : ''
    if (!title || chars(title) > POST_LIMITS.title) return { error: POST_MESSAGES.badTitle }
    edit.title = title
  }
  if (v.slug !== undefined) {
    const slug = typeof v.slug === 'string' ? v.slug.trim() : ''
    if (!slug || chars(slug) > POST_LIMITS.slug) return { error: POST_MESSAGES.badSlug }
    edit.slug = slug
  }
  if (v.categories !== undefined) {
    if (!Array.isArray(v.categories) || !v.categories.length) return { error: POST_MESSAGES.noCategories }
    if (v.categories.length > POST_LIMITS.categories || !v.categories.every(isId)) return bad
    edit.categories = [...new Set(v.categories)]
  }
  if (v.status !== undefined) {
    if (!SETTABLE.includes(v.status as SettableStatus)) return bad
    edit.status = v.status as SettableStatus
  }
  return Object.keys(edit).length ? { op: 'edit', items, ...edit } : bad
}

/** What happened to one post. `post` is its new row, null once it is deleted for good. `slug_taken`: WordPress keeps another slug than the one asked for. */
export type PostResult = { id: number; title: string } & ({ ok: true; post: Post | null; slug_taken: boolean } | { ok: false; error: string; done: boolean })
export type PostFrom = { title: string; slug: string; status: PostStatus }
/** The same with what the log needs and the page does not: how the post was before. */
export type PostAnswer = { result: PostResult; from: PostFrom | null }

/** The connector's answer to a change, one entry per post asked for and in that order; null when it is not that. */
export function parsePostAnswers(value: unknown, items: PostItem[], op: PostOp): PostAnswer[] | null {
  const results = record(value)?.results
  if (!Array.isArray(results) || results.length !== items.length) return null
  const answers = results.map((entry, index): PostAnswer | null => {
    const v = record(entry), id = items[index].id
    if (!v || v.id !== id || typeof v.ok !== 'boolean') return null
    const title = text(v.title, 1200) || items[index].title
    // `done` false: the time budget ended before this post's turn, so nothing was tried.
    if (!v.ok) return { result: { id, title, ok: false, error: postRefusal(String(v.code), text(v.message, 1000) ?? ''), done: v.code !== 'time' }, from: null }
    const post = op === 'delete' ? null : parsePost(v.post), from = record(v.from)
    if (op !== 'delete' && !post) return null
    return {
      result: { id, title, ok: true, post, slug_taken: v.slug_taken === true },
      from: from && Object.hasOwn(POST_STATUSES, String(from.status)) ? { title: text(from.title, 1200) ?? '', slug: text(from.slug, 1000) ?? '', status: from.status as PostStatus } : null,
    }
  })
  return answers.includes(null) ? null : answers as PostAnswer[]
}

/** A time on the site's clock as a person reads it: "31 Des 2026 08.00". It has no zone, so it is formatted as if it were UTC. */
export function wallTime(date: string, locale: string): string {
  const moment = new Date(`${date.length === 16 ? `${date}:00` : date}Z`)
  if (Number.isNaN(moment.getTime())) return date
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(moment)
}
