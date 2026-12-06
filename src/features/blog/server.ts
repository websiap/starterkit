// Posts, categories, and tags (docs/blog/SPEC.md §1). Runs only inside the Durable Object. Every write that touches
// several rows runs in one `transactionSync`; nothing awaits between a check and the write that depends on it.
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { mediaIdsOf } from './markdown'
import { dropUses, mediaExists, syncUses } from './media/server'
import {
  LIMITS, NOW_SQL, readingMinutes, slugify, summaryOf, visibleSql,
  type Category, type CategoryInput, type FieldErrors, type Post, type PostInput, type PostStats, type PostSummary, type Tag,
} from './contract'

/** The admin's state of a post: a published post whose time is still ahead is scheduled. */
const STATE_SQL = `CASE WHEN status = 'draft' THEN 'draft' WHEN published_at > ${NOW_SQL} THEN 'scheduled' ELSE 'published' END`

type PostRow = Omit<Post, 'tags'>
const POST_COLUMNS = `id, title, slug, excerpt, body, cover_id, cover_alt, category_id, status, ${STATE_SQL} AS state, published_at, created_at, updated_at`

/** A strictly later stamp than `previous`, so two writes within one millisecond never share an `updated_at`. */
const nextStamp = (previous: string) => new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString()

/** The first free slug of `table` starting from `base` (`base`, `base-2`, …), ignoring the row `except`. */
function freeSlug(sql: SqlStorage, table: string, base: string, except: number | null = null): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`
    const slug = base.slice(0, LIMITS.slug - suffix.length).replace(/-+$/, '') + suffix
    if (!sql.exec(`SELECT 1 FROM ${table} WHERE slug = ? AND id IS NOT ?`, slug, except).toArray().length) return slug
  }
}

const slugTaken = (sql: SqlStorage, table: string, slug: string, except: number | null) =>
  sql.exec(`SELECT 1 FROM ${table} WHERE slug = ? AND id IS NOT ?`, slug, except).toArray().length > 0

function tagsOf(sql: SqlStorage, postId: number): string[] {
  return sql.exec<{ name: string }>('SELECT t.name FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = ? ORDER BY pt.position', postId).toArray().map((row) => row.name)
}

export function getPost(sql: SqlStorage, id: number): Post | null {
  const row = sql.exec<PostRow>(`SELECT ${POST_COLUMNS} FROM blog_posts WHERE id = ?`, id).toArray()[0]
  return row ? { ...row, tags: tagsOf(sql, id) } : null
}

// Admin list and dashboard

function postListSpec(sql: SqlStorage): ListSpec {
  const categories = Object.fromEntries(sql.exec<{ id: number }>('SELECT id FROM blog_categories').toArray().map(({ id }) => [String(id), id]))
  return {
    search: 'title',
    sort: { title: 'title COLLATE NOCASE', published_at: 'coalesce(published_at, created_at)', updated_at: 'updated_at' },
    defaultSort: '-updated_at',
    facets: {
      state: { column: STATE_SQL, values: { draft: 'draft', scheduled: 'scheduled', published: 'published' } },
      category: { column: 'coalesce(category_id, 0)', values: { none: 0, ...categories } },
    },
  }
}

/** `search` is the raw query string of the request (q, sort, page, size, state, category, and tag by slug). */
export function listPosts(sql: SqlStorage, search: string): ListPage<PostSummary> {
  const spec = postListSpec(sql)
  const params = new URLSearchParams(search)
  const tag = params.get('tag')
  const base = tag ? { where: 'id IN (SELECT pt.post_id FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE t.slug = ?)', params: [tag] } : undefined
  return listPage<PostSummary>(sql, 'blog_posts', `id, title, slug, status, ${STATE_SQL} AS state, category_id, published_at, updated_at`, spec, parseListQuery(params, spec), base)
}

export function postStats(sql: SqlStorage): PostStats {
  const counts = sql.exec<{ state: string; n: number }>(`SELECT ${STATE_SQL} AS state, count(*) AS n FROM blog_posts GROUP BY 1`).toArray()
  const count = (state: string) => counts.find((row) => row.state === state)?.n ?? 0
  const drafts = sql.exec<PostStats['drafts'][number]>("SELECT id, title, updated_at FROM blog_posts WHERE status = 'draft' ORDER BY updated_at DESC, id DESC LIMIT 5").toArray()
  return { published: count('published'), scheduled: count('scheduled'), draft: count('draft'), drafts }
}

// Writes

export type WriteResult = { post: Post } | { errors: FieldErrors } | { conflict: Post } | null

/** Finds or creates each tag by name (ignoring case), in order. */
function tagIds(sql: SqlStorage, names: string[]): number[] {
  return names.map((name) => {
    const found = sql.exec<{ id: number }>('SELECT id FROM blog_tags WHERE name = ? COLLATE NOCASE', name).toArray()[0]
    if (found) return found.id
    return sql.exec<{ id: number }>('INSERT INTO blog_tags (name, slug) VALUES (?, ?) RETURNING id', name, freeSlug(sql, 'blog_tags', slugify(name))).one().id
  })
}

/** What else a post's write keeps in step, in the same transaction: its media uses (and its search entry). */
function afterPostWrite(sql: SqlStorage, post: Post) {
  syncUses(sql, 'post', post.id, [post.cover_id, ...mediaIdsOf(post.body)])
}

/**
 * Creates a post (`id` null) or updates one. An update sends the `updated_at` it read: a different one answers with
 * the current post. A new post is a draft.
 */
export function savePost(storage: DurableObjectStorage, input: PostInput, id: number | null, expected: string | null): WriteResult {
  const { sql } = storage
  return storage.transactionSync((): WriteResult => {
    const current = id === null ? null : getPost(sql, id)
    if (id !== null && !current) return null
    if (current && current.updated_at !== expected) return { conflict: current }

    const errors: FieldErrors = {}
    if (input.cover_id !== null && !mediaExists(sql, input.cover_id)) errors.cover_id = 'Gambar sampul tidak ditemukan.'
    let slug = input.slug
    if (!slug) slug = freeSlug(sql, 'blog_posts', slugify(input.title) || 'artikel', id)
    else if (slugTaken(sql, 'blog_posts', slug, id)) errors.slug = 'Slug sudah dipakai artikel lain.'
    if (input.category_id !== null && !sql.exec('SELECT 1 FROM blog_categories WHERE id = ?', input.category_id).toArray().length) errors.category_id = 'Kategori tidak ditemukan.'
    if (Object.keys(errors).length) return { errors }

    const derived = [summaryOf(input.excerpt, input.body), readingMinutes(input.body)] as const
    const values = [input.title, slug, input.excerpt, input.body, ...derived, input.cover_id, input.cover_alt, input.category_id] as const
    const postId = current
      ? (sql.exec(`UPDATE blog_posts SET title = ?, slug = ?, excerpt = ?, body = ?, summary = ?, reading_minutes = ?, cover_id = ?, cover_alt = ?, category_id = ?, updated_at = ? WHERE id = ?`,
          ...values, nextStamp(current.updated_at), current.id), current.id)
      : sql.exec<{ id: number }>(`INSERT INTO blog_posts (title, slug, excerpt, body, summary, reading_minutes, cover_id, cover_alt, category_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...values).one().id

    sql.exec('DELETE FROM blog_post_tags WHERE post_id = ?', postId)
    tagIds(sql, input.tags).forEach((tagId, position) => sql.exec('INSERT INTO blog_post_tags (post_id, tag_id, position) VALUES (?, ?, ?)', postId, tagId, position))
    const post = getPost(sql, postId)!
    afterPostWrite(sql, post)
    return { post }
  })
}

/**
 * Publishes a post. `publishedAt` schedules (future) or back-dates (past) it; without one the post keeps the time of
 * its first publish, or gets now.
 */
export function publishPost(storage: DurableObjectStorage, id: number, expected: string, publishedAt: string | null): WriteResult {
  return setStatus(storage, id, expected, 'published', publishedAt)
}

/** Returns a post to draft. It keeps `published_at`. */
export function unpublishPost(storage: DurableObjectStorage, id: number, expected: string): WriteResult {
  return setStatus(storage, id, expected, 'draft', null)
}

function setStatus(storage: DurableObjectStorage, id: number, expected: string, status: 'draft' | 'published', publishedAt: string | null): WriteResult {
  const { sql } = storage
  return storage.transactionSync((): WriteResult => {
    const current = getPost(sql, id)
    if (!current) return null
    if (current.updated_at !== expected) return { conflict: current }
    const stamp = nextStamp(current.updated_at)
    const when = status === 'published' ? publishedAt ?? current.published_at ?? new Date(Date.now()).toISOString() : current.published_at
    sql.exec('UPDATE blog_posts SET status = ?, published_at = ?, updated_at = ? WHERE id = ?', status, when, stamp, id)
    return { post: getPost(sql, id)! }
  })
}

export function deletePost(storage: DurableObjectStorage, id: number): boolean {
  return storage.transactionSync(() => {
    const deleted = storage.sql.exec('DELETE FROM blog_posts WHERE id = ? RETURNING id', id).toArray().length !== 0
    if (deleted) dropUses(storage.sql, 'post', id)
    return deleted
  })
}

// Categories and tags (admin)

export function listCategories(sql: SqlStorage): Category[] {
  return sql.exec<Category>(`SELECT c.id, c.name, c.slug, c.description, count(p.id) AS post_count
    FROM blog_categories c LEFT JOIN blog_posts p ON p.category_id = c.id GROUP BY c.id ORDER BY c.name COLLATE NOCASE, c.id`).toArray()
}

export type CategoryResult = { category: Category } | { errors: FieldErrors } | null

export function saveCategory(sql: SqlStorage, input: CategoryInput, id: number | null): CategoryResult {
  if (id !== null && !sql.exec('SELECT 1 FROM blog_categories WHERE id = ?', id).toArray().length) return null
  const errors: FieldErrors = {}
  if (sql.exec('SELECT 1 FROM blog_categories WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, id).toArray().length) errors.name = 'Nama kategori sudah dipakai.'
  let slug = input.slug
  if (!slug) slug = freeSlug(sql, 'blog_categories', slugify(input.name), id)
  else if (slugTaken(sql, 'blog_categories', slug, id)) errors.slug = 'Slug sudah dipakai kategori lain.'
  if (Object.keys(errors).length) return { errors }
  const saved = id === null
    ? sql.exec<{ id: number }>('INSERT INTO blog_categories (name, slug, description) VALUES (?, ?, ?) RETURNING id', input.name, slug, input.description).one().id
    : (sql.exec('UPDATE blog_categories SET name = ?, slug = ?, description = ? WHERE id = ?', input.name, slug, input.description, id), id)
  return { category: listCategories(sql).find((category) => category.id === saved)! }
}

/** Deleting a category leaves its posts uncategorized (ON DELETE SET NULL). */
export function deleteCategory(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM blog_categories WHERE id = ? RETURNING id', id).toArray().length !== 0
}

export function listTags(sql: SqlStorage): Tag[] {
  return sql.exec<Tag>(`SELECT t.id, t.name, t.slug, count(pt.post_id) AS post_count
    FROM blog_tags t LEFT JOIN blog_post_tags pt ON pt.tag_id = t.id GROUP BY t.id ORDER BY t.name COLLATE NOCASE, t.id`).toArray()
}

export type TagResult = { tag: Tag } | { errors: FieldErrors } | null

export function saveTag(sql: SqlStorage, input: { name: string; slug: string }, id: number | null): TagResult {
  if (id !== null && !sql.exec('SELECT 1 FROM blog_tags WHERE id = ?', id).toArray().length) return null
  const errors: FieldErrors = {}
  if (sql.exec('SELECT 1 FROM blog_tags WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, id).toArray().length) errors.name = 'Nama tag sudah dipakai.'
  let slug = input.slug
  if (!slug) slug = freeSlug(sql, 'blog_tags', slugify(input.name), id)
  else if (slugTaken(sql, 'blog_tags', slug, id)) errors.slug = 'Slug sudah dipakai tag lain.'
  if (Object.keys(errors).length) return { errors }
  const saved = id === null
    ? sql.exec<{ id: number }>('INSERT INTO blog_tags (name, slug) VALUES (?, ?) RETURNING id', input.name, slug).one().id
    : (sql.exec('UPDATE blog_tags SET name = ?, slug = ? WHERE id = ?', input.name, slug, id), id)
  return { tag: listTags(sql).find((tag) => tag.id === saved)! }
}

/** Deleting a tag removes it from its posts (ON DELETE CASCADE on blog_post_tags). */
export function deleteTag(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM blog_tags WHERE id = ? RETURNING id', id).toArray().length !== 0
}

// Public reads: visible posts only (SPEC §1, "visible").

export type PublicPostSummary = {
  id: number
  title: string
  slug: string
  summary: string
  published_at: string
  reading_minutes: number
  cover_id: number | null
  cover_alt: string
  category_name: string | null
  category_slug: string | null
}
export type PublicPost = PublicPostSummary & {
  body: string
  updated_at: string
  tags: { name: string; slug: string }[]
  previous: { title: string; slug: string } | null
  next: { title: string; slug: string } | null
}
export type PublicList = { items: PublicPostSummary[]; total: number; page: number; pages: number; size: number }
export type Topic = { name: string; slug: string; description: string; count: number }

const SUMMARY_COLUMNS = `p.id, p.title, p.slug, p.summary, p.published_at, p.reading_minutes, p.cover_id, p.cover_alt, c.name AS category_name, c.slug AS category_slug`
const SUMMARY_FROM = 'blog_posts p LEFT JOIN blog_categories c ON c.id = p.category_id'

/**
 * One page of visible posts: all of them, those of a category or a tag (by id), newest first, or those matching an
 * FTS5 query (`ftsQuery`), best first. Visibility is checked here, at query time, so a scheduled post shows up when
 * its time comes without a write.
 */
function visiblePage(sql: SqlStorage, page: number, filter: { category?: number; tag?: number; match?: string } = {}): PublicList {
  const size = getSetting(sql, 'blog.postsPerPage')
  const where = [visibleSql('p')]
  const params: SqlStorageValue[] = []
  if (filter.category !== undefined) { where.push('p.category_id = ?'); params.push(filter.category) }
  if (filter.tag !== undefined) { where.push('p.id IN (SELECT post_id FROM blog_post_tags WHERE tag_id = ?)'); params.push(filter.tag) }
  const from = filter.match === undefined ? SUMMARY_FROM : 'blog_search JOIN blog_posts p ON p.id = blog_search.rowid LEFT JOIN blog_categories c ON c.id = p.category_id'
  if (filter.match !== undefined) { where.unshift('blog_search MATCH ?'); params.unshift(filter.match) }
  const order = filter.match === undefined ? 'p.published_at DESC, p.id DESC' : 'bm25(blog_search, 5.0, 2.0, 1.0), p.published_at DESC'
  const condition = where.join(' AND ')
  const total = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${from} WHERE ${condition}`, ...params).one().n
  const items = sql.exec<PublicPostSummary>(`SELECT ${SUMMARY_COLUMNS} FROM ${from} WHERE ${condition} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params, size, (page - 1) * size).toArray()
  return { items, total, page, pages: Math.max(1, Math.ceil(total / size)), size }
}

/**
 * The FTS5 query for what a reader typed (copied from usecase/ruangtim `search.ts`): each word as a quoted prefix, all
 * required, so FTS5 operators typed by readers mean nothing. Null when nothing is searchable.
 */
export function ftsQuery(input: string): string | null {
  const words = (input.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8)
  return words.length ? words.map((word) => `"${word}"*`).join(' ') : null
}

/** `/cari?q=`: visible posts matching the words of `query` in their title, excerpt, or body. */
export function publicSearch(sql: SqlStorage, query: string, page: number): PublicList {
  const match = ftsQuery(query)
  if (!match) return { items: [], total: 0, page: 1, pages: 1, size: getSetting(sql, 'blog.postsPerPage') }
  return visiblePage(sql, page, { match })
}

export function publicPosts(sql: SqlStorage, page: number): PublicList {
  return visiblePage(sql, page)
}

/** A category's page, or null when it is missing or has no visible post. */
export function publicCategory(sql: SqlStorage, slug: string, page: number): { topic: Topic; list: PublicList } | null {
  const topic = sql.exec<Topic & { id: number }>(`SELECT c.id, c.name, c.slug, c.description, count(p.id) AS count
    FROM blog_categories c JOIN blog_posts p ON p.category_id = c.id AND ${visibleSql('p')} WHERE c.slug = ? GROUP BY c.id`, slug).toArray()[0]
  if (!topic) return null
  const { id, ...rest } = topic
  return { topic: rest, list: visiblePage(sql, page, { category: id }) }
}

/** A tag's page, or null when it is missing or has no visible post. */
export function publicTag(sql: SqlStorage, slug: string, page: number): { topic: Topic; list: PublicList } | null {
  const topic = sql.exec<Topic & { id: number }>(`SELECT t.id, t.name, t.slug, '' AS description, count(p.id) AS count
    FROM blog_tags t JOIN blog_post_tags pt ON pt.tag_id = t.id JOIN blog_posts p ON p.id = pt.post_id AND ${visibleSql('p')} WHERE t.slug = ? GROUP BY t.id`, slug).toArray()[0]
  if (!topic) return null
  const { id, ...rest } = topic
  return { topic: rest, list: visiblePage(sql, page, { tag: id }) }
}

/** Categories and tags with at least one visible post (sidebar, sitemap). */
export function publicTopics(sql: SqlStorage): { categories: Topic[]; tags: Topic[] } {
  const categories = sql.exec<Topic>(`SELECT c.name, c.slug, c.description, count(p.id) AS count FROM blog_categories c
    JOIN blog_posts p ON p.category_id = c.id AND ${visibleSql('p')} GROUP BY c.id ORDER BY c.name COLLATE NOCASE`).toArray()
  const tags = sql.exec<Topic>(`SELECT t.name, t.slug, '' AS description, count(p.id) AS count FROM blog_tags t JOIN blog_post_tags pt ON pt.tag_id = t.id
    JOIN blog_posts p ON p.id = pt.post_id AND ${visibleSql('p')} GROUP BY t.id ORDER BY t.name COLLATE NOCASE`).toArray()
  return { categories, tags }
}

function fullPost(sql: SqlStorage, where: string, value: SqlStorageValue, withNeighbours: boolean): PublicPost | null {
  const row = sql.exec<Omit<PublicPost, 'tags' | 'previous' | 'next'>>(`SELECT ${SUMMARY_COLUMNS}, p.body, p.updated_at FROM ${SUMMARY_FROM} WHERE ${where}`, value).toArray()[0]
  if (!row) return null
  const tags = sql.exec<{ name: string; slug: string }>('SELECT t.name, t.slug FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = ? ORDER BY pt.position', row.id).toArray()
  const neighbour = (direction: '<' | '>') => withNeighbours && row.published_at
    ? sql.exec<{ title: string; slug: string }>(`SELECT p.title, p.slug FROM blog_posts p WHERE ${visibleSql('p')} AND (p.published_at, p.id) ${direction} (?, ?)
        ORDER BY p.published_at ${direction === '<' ? 'DESC' : 'ASC'}, p.id ${direction === '<' ? 'DESC' : 'ASC'} LIMIT 1`, row.published_at, row.id).toArray()[0] ?? null
    : null
  return { ...row, tags, previous: neighbour('<'), next: neighbour('>') }
}

/** A visible post by slug, with its neighbours in time. */
export function publicPost(sql: SqlStorage, slug: string): PublicPost | null {
  return fullPost(sql, `p.slug = ? AND ${visibleSql('p')}`, slug, true)
}

/** Any post by id, in any status, for an admin's preview. `published_at` falls back to the post's last change. */
export function previewPost(sql: SqlStorage, id: number): PublicPost | null {
  const post = fullPost(sql, 'p.id = ?', id, false)
  return post && { ...post, published_at: post.published_at ?? post.updated_at }
}

/** Every visible post, newest first: the archive. */
export function publicArchive(sql: SqlStorage): Pick<PublicPostSummary, 'title' | 'slug' | 'published_at'>[] {
  return sql.exec<Pick<PublicPostSummary, 'title' | 'slug' | 'published_at'>>(`SELECT p.title, p.slug, p.published_at FROM blog_posts p WHERE ${visibleSql('p')} ORDER BY p.published_at DESC, p.id DESC`).toArray()
}

export type FeedPost = PublicPostSummary & { body: string; updated_at: string }

/** The feed (SPEC §2): the 20 newest visible posts with their bodies. */
export function feedPosts(sql: SqlStorage): FeedPost[] {
  return sql.exec<FeedPost>(`SELECT ${SUMMARY_COLUMNS}, p.body, p.updated_at FROM ${SUMMARY_FROM} WHERE ${visibleSql('p')}
    ORDER BY p.published_at DESC, p.id DESC LIMIT 20`).toArray()
}

/** Every visible post's address and last change, for the sitemap. */
export function sitemapPosts(sql: SqlStorage): { slug: string; updated_at: string }[] {
  return sql.exec<{ slug: string; updated_at: string }>(`SELECT p.slug, p.updated_at FROM blog_posts p WHERE ${visibleSql('p')} ORDER BY p.published_at DESC, p.id DESC`).toArray()
}
