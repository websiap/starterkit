// Changelog entries ("Catatan rilis") and the posts they ship (docs/feedback/SPEC.md, "Help center and changelog").
// Runs only inside the Durable Object. Staff draft; only an admin publishes or changes a published entry (the route
// says whether the caller is one, and the check sits in the same block as the write). Publishing may set the linked
// posts to Selesai in the same write.
import type { ChangelogEntry, ChangelogInput, ChangelogPost, HelpFailure } from './contract'
import { freeSlug } from './products'
import { staffName, type StaffAccount } from './staff-name'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Fail = { error: HelpFailure }
const fail = (error: HelpFailure): Fail => ({ error })

/** Who reads: the portal (published entries of a live product, posts on public boards) or staff (everything). */
export type ChangelogScope = 'public' | 'staff'

type EntryRow = Omit<ChangelogEntry, 'posts' | 'author'> & StaffAccount

const ENTRY_SELECT = `SELECT e.id, e.product_id, e.slug, e.version, e.title, e.body, e.status, e.published_at, u.username, u.display_name, e.created_at, e.updated_at
  FROM fb_changelog e JOIN fb_products pr ON pr.id = e.product_id LEFT JOIN users u ON u.id = e.created_by`
const visible = (scope: ChangelogScope) => scope === 'public' ? "AND e.status = 'published' AND pr.archived_at IS NULL" : ''

function withPosts(sql: SqlStorage, rows: EntryRow[], scope: ChangelogScope): ChangelogEntry[] {
  if (!rows.length) return []
  const links = sql.exec<Omit<ChangelogPost, 'is_public'> & { changelog_id: number; is_public: number }>(`SELECT l.changelog_id, p.id, p.slug, p.title, p.status, p.vote_count, b.is_public
    FROM fb_changelog_posts l JOIN fb_posts p ON p.id = l.post_id JOIN fb_boards b ON b.id = p.board_id
    WHERE l.changelog_id IN (${rows.map(() => '?').join(',')}) ${scope === 'public' ? 'AND b.is_public = 1' : ''}
    ORDER BY p.vote_count DESC, p.id`, ...rows.map(row => row.id)).toArray()
  return rows.map(({ username, display_name, ...row }) => ({
    ...row, author: scope === 'staff' && username !== null ? staffName({ username, display_name }, null) : null,
    posts: links.filter(link => link.changelog_id === row.id).map(({ changelog_id: _id, is_public, ...post }) => ({ ...post, is_public: is_public === 1 })),
  }))
}

/** A product's entries: published ones newest first for the portal; for staff, drafts first, then published. */
import { feedbackCacheOf, setBounded } from './cache'

export function listChangelog(sql: SqlStorage, productId: number, scope: ChangelogScope, limit = 100): ChangelogEntry[] | null {
  const cache = scope === 'public' ? feedbackCacheOf(sql) : null
  const key = `${productId}:${limit}`
  if (cache && cache.changelog.has(key)) return cache.changelog.get(key)!
  if (!sql.exec(`SELECT 1 FROM fb_products WHERE id = ? ${scope === 'public' ? 'AND archived_at IS NULL' : ''}`, productId).toArray().length) {
    if (cache) setBounded(cache.changelog, key, null)
    return null
  }
  const rows = sql.exec<EntryRow>(`${ENTRY_SELECT} WHERE e.product_id = ? ${visible(scope)}
    ORDER BY e.status = 'published', e.published_at DESC, e.updated_at DESC LIMIT ?`, productId, limit).toArray()
  const result = withPosts(sql, rows, scope)
  if (cache) setBounded(cache.changelog, key, result)
  return result
}

export function getChangelog(sql: SqlStorage, productId: number, ref: { id: number } | { slug: string }, scope: ChangelogScope): ChangelogEntry | null {
  const [column, value] = 'id' in ref ? ['e.id', ref.id] : ['e.slug', ref.slug]
  const rows = sql.exec<EntryRow>(`${ENTRY_SELECT} WHERE e.product_id = ? AND ${column} = ? ${visible(scope)}`, productId, value).toArray()
  return withPosts(sql, rows, scope)[0] ?? null
}

/** True when every id is a root post of the product (a merged post ships through its root). */
const ownPosts = (sql: SqlStorage, productId: number, ids: number[]) => !ids.length
  || sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM fb_posts WHERE product_id = ? AND merged_into IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    productId, ...ids).one().n === ids.length

function link(sql: SqlStorage, id: number, postIds: number[]) {
  sql.exec('DELETE FROM fb_changelog_posts WHERE changelog_id = ?', id)
  for (const postId of postIds) sql.exec('INSERT INTO fb_changelog_posts (changelog_id, post_id) VALUES (?, ?)', id, postId)
}

/** A new draft. Linked posts must be root posts of the product. */
export function createChangelog(storage: Storage, productId: number, userId: number | null, input: ChangelogInput, now = Date.now()): ChangelogEntry | Fail {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return fail('missing')
  if (!ownPosts(sql, productId, input.postIds)) return fail('posts')
  return storage.transactionSync(() => {
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_changelog (product_id, slug, version, title, body, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, productId, freeSlug(sql, 'fb_changelog', productId, input.title, 'rilis'), input.version,
    input.title, input.body, userId, now, now).one()
    link(sql, id, input.postIds)
    return getChangelog(sql, productId, { id }, 'staff')!
  })
}

const entryStatus = (sql: SqlStorage, productId: number, id: number) =>
  sql.exec<{ status: 'draft' | 'published' }>('SELECT status FROM fb_changelog WHERE product_id = ? AND id = ?', productId, id).toArray()[0]?.status ?? null

/** Saves an entry; the slug stays. A published entry only by an admin. */
export function updateChangelog(storage: Storage, productId: number, id: number, input: ChangelogInput, admin: boolean, now = Date.now()): ChangelogEntry | Fail {
  const { sql } = storage
  const status = entryStatus(sql, productId, id)
  if (!status) return fail('missing')
  if (status === 'published' && !admin) return fail('admin')
  if (!ownPosts(sql, productId, input.postIds)) return fail('posts')
  return storage.transactionSync(() => {
    sql.exec('UPDATE fb_changelog SET version = ?, title = ?, body = ?, updated_at = ? WHERE id = ?', input.version, input.title, input.body, now, id)
    link(sql, id, input.postIds)
    return getChangelog(sql, productId, { id }, 'staff')!
  })
}

/** Deletes an entry (its links go with it, the posts stay). A published entry only by an admin. */
export function deleteChangelog(storage: Storage, productId: number, id: number, admin: boolean): { deleted: true } | Fail {
  const status = entryStatus(storage.sql, productId, id)
  if (!status) return fail('missing')
  if (status === 'published' && !admin) return fail('admin')
  storage.sql.exec('DELETE FROM fb_changelog WHERE id = ?', id)
  return { deleted: true }
}

/** Publishes a draft (admin routes only). `markDone` sets its linked posts to Selesai in the same write. */
export function publishChangelog(storage: Storage, productId: number, id: number, markDone: boolean, now = Date.now()): ChangelogEntry | Fail {
  const { sql } = storage
  const status = entryStatus(sql, productId, id)
  if (!status) return fail('missing')
  if (status === 'published') return fail('published')
  return storage.transactionSync(() => {
    sql.exec("UPDATE fb_changelog SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?", now, now, id)
    if (markDone) {
      sql.exec(`UPDATE fb_posts SET status = 'done', status_changed_at = ?, updated_at = ?
        WHERE status != 'done' AND id IN (SELECT post_id FROM fb_changelog_posts WHERE changelog_id = ?)`, now, now, id)
    }
    return getChangelog(sql, productId, { id }, 'staff')!
  })
}
