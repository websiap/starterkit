// Posts, votes, comments, and merges (docs/feedback/SPEC.md, "Feedback board and portal"). Runs only inside the Durable
// Object. Every query takes the product id: a post of another product answers like a missing one. A root post counts
// the distinct visitors who voted on it or on a post merged into it, and the visible comments of both; `recount` runs
// in the same synchronous block as every change that affects those numbers.
import { POST_LIMITS, readSettings, type Author, type Comment, type CommentInput, type OwnPostPatch, type PostDetail, type PostFailure,
  type PostInput, type PostPage, type PostQuery, type PostSource, type PostStatus, type PostSummary, type SimilarPost, type StaffPostPatch } from './contract'
import { freeSlug } from './products'
import { ftsQuery, likePattern } from './search'
import { staffName, type StaffAccount } from './staff-name'
import { ensureVisitor, findVisitor, type VisitorRef } from './visitors'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** A visitor acting through the portal or the widget, by the hash of their browser token. */
export type VisitorActor = { kind: 'visitor'; tokenHash: string; source: 'portal' | 'widget' }
/** A staff member acting from `/app` or through MCP. */
export type StaffActor = { kind: 'staff'; userId: number; source: 'staff' | 'mcp' }
export type Actor = VisitorActor | StaffActor

/** How a read sees posts: the public (public boards of a live product, no internal notes) or staff. */
export type Viewer = { kind: 'public'; tokenHash: string | null } | { kind: 'staff' }

type Fail = { error: PostFailure }
const fail = (error: PostFailure): Fail => ({ error })

// ---- Shared pieces ----

type PostRow = {
  id: number; product_id: number; board_id: number; slug: string; title: string; body: string; status: PostStatus
  status_changed_at: number; author_visitor_id: number | null; author_user_id: number | null; source: PostSource
  merged_into: number | null; pinned: number; vote_count: number; comment_count: number; created_at: number; updated_at: number
}

/** The ids of a post and the posts merged into it. */
const FAMILY = '(SELECT f.id FROM fb_posts f WHERE f.id = p.id OR f.merged_into = p.id)'

/** A post of the product that `viewer` may see (public: on a public board of a live product), or null. */
function findPost(sql: SqlStorage, productId: number, id: number, viewer: Viewer['kind']): PostRow | null {
  const visible = viewer === 'public' ? `AND b.is_public = 1 AND pr.archived_at IS NULL` : ''
  return sql.exec<PostRow>(`SELECT p.* FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id JOIN fb_products pr ON pr.id = p.product_id
    WHERE p.product_id = ? AND p.id = ? ${visible}`, productId, id).toArray()[0] ?? null
}

/** Sets a post's counts from its votes and visible comments (and, for a root, those of the posts merged into it). */
export function recount(sql: SqlStorage, postId: number) {
  sql.exec(`UPDATE fb_posts AS p SET
      vote_count = (SELECT COUNT(DISTINCT visitor_id) FROM fb_votes WHERE post_id IN ${FAMILY}),
      comment_count = (SELECT COUNT(*) FROM fb_comments WHERE post_id IN ${FAMILY} AND internal = 0 AND deleted_at IS NULL)
    WHERE p.id = ?`, postId)
}

/** The visitor behind a token on a write, registering a guest unless the product turned guests off. */
function actingVisitor(sql: SqlStorage, productId: number, tokenHash: string, now: number): VisitorRef | Fail {
  const product = sql.exec<{ settings: string }>('SELECT settings FROM fb_products WHERE id = ? AND archived_at IS NULL', productId).toArray()[0]
  if (!product) return fail('missing')
  const found = findVisitor(sql, productId, tokenHash)
  if (!readSettings(product.settings).allowGuests && found?.kind !== 'sso') return fail('guests-off')
  return ensureVisitor(sql, productId, tokenHash, now)
}

const viewerId = (sql: SqlStorage, productId: number, viewer: Viewer) =>
  viewer.kind === 'public' && viewer.tokenHash ? findVisitor(sql, productId, viewer.tokenHash)?.id ?? null : null

/** A visitor may change their own post or comment for 15 minutes, while nobody else voted on it or commented. */
const withinWindow = (createdAt: number, now: number) => createdAt > now - POST_LIMITS.editWindowMs

function othersReacted(sql: SqlStorage, post: PostRow, visitorId: number): boolean {
  return sql.exec(`SELECT 1 FROM fb_votes WHERE post_id = ? AND visitor_id != ?
    UNION ALL SELECT 1 FROM fb_comments WHERE post_id = ? AND internal = 0 AND (author_kind = 'staff' OR author_visitor_id IS NOT ?) LIMIT 1`,
  post.id, visitorId, post.id, visitorId).toArray().length > 0
}

// ---- Reads ----

type SummaryRow = Omit<PostSummary, 'pinned' | 'voted'> & { pinned: number; voted: number }
const SUMMARY_COLUMNS = `p.id, p.product_id, p.board_id, p.slug, p.title, substr(p.body, 1, 300) AS excerpt, p.status, p.pinned, p.vote_count, p.comment_count, p.source,
  p.merged_into, p.created_at, p.status_changed_at`
const votedBy = (visitorId: number | null) => visitorId === null ? '0' : `EXISTS (SELECT 1 FROM fb_votes WHERE visitor_id = ${visitorId} AND post_id IN ${FAMILY})`
const toSummary = ({ pinned, voted, ...row }: SummaryRow): PostSummary => ({ ...row, pinned: pinned === 1, voted: voted === 1 })


/** Root posts of a product, filtered and sorted; the public sees only public boards of a live product, pinned first. */
export function listPosts(sql: SqlStorage, productId: number, query: PostQuery, viewer: Viewer, now = Date.now()): PostPage | null {
  if (!sql.exec(`SELECT 1 FROM fb_products WHERE id = ? ${viewer.kind === 'public' ? 'AND archived_at IS NULL' : ''}`, productId).toArray().length) return null
  const where = ['p.product_id = ?', 'p.merged_into IS NULL']
  const params: unknown[] = [productId]
  if (viewer.kind === 'public') where.push('b.is_public = 1')
  if (query.boardId !== null) { where.push('p.board_id = ?'); params.push(query.boardId) }
  if (query.status !== null) { where.push('p.status = ?'); params.push(query.status) }
  if (query.search) {
    const match = ftsQuery(query.search)
    if (match) { where.push('p.id IN (SELECT rowid FROM fb_posts_fts WHERE fb_posts_fts MATCH ? AND product_id = ?)'); params.push(match, productId) }
    else { where.push("p.title LIKE ? ESCAPE '\\'"); params.push(likePattern(query.search)) }
  }
  const trending = `(SELECT COUNT(*) FROM fb_votes WHERE post_id IN ${FAMILY} AND created_at > ${now - 14 * 24 * 60 * 60 * 1000})`
  const order = { votes: 'p.vote_count DESC, p.id DESC', newest: 'p.id DESC', trending: `${trending} DESC, p.vote_count DESC, p.id DESC` }[query.sort]
  const offset = query.cursor ? Number(query.cursor) : 0
  const rows = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS}, ${votedBy(viewerId(sql, productId, viewer))} AS voted
    FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id WHERE ${where.join(' AND ')}
    ORDER BY ${viewer.kind === 'public' ? 'p.pinned DESC, ' : ''}${order} LIMIT ? OFFSET ?`, ...params, POST_LIMITS.page + 1, offset).toArray()
  const more = rows.length > POST_LIMITS.page
  return { posts: rows.slice(0, POST_LIMITS.page).map(toSummary), next: more ? String(offset + POST_LIMITS.page) : null }
}

/** Up to 5 root posts like `title` ("Mungkin sudah ada"), best match first. */
export function similarPosts(sql: SqlStorage, productId: number, title: string, viewer: Viewer['kind']): SimilarPost[] {
  const match = ftsQuery(title, true)
  const visible = viewer === 'public' ? 'AND b.is_public = 1 AND pr.archived_at IS NULL' : ''
  const joins = 'JOIN fb_boards b ON b.id = p.board_id JOIN fb_products pr ON pr.id = p.product_id'
  if (match) {
    return sql.exec<SimilarPost>(`SELECT p.id, p.slug, p.title, p.status, p.vote_count FROM fb_posts_fts s JOIN fb_posts p ON p.id = s.rowid ${joins}
      WHERE fb_posts_fts MATCH ? AND s.product_id = ? AND p.product_id = ? AND p.merged_into IS NULL ${visible}
      ORDER BY bm25(fb_posts_fts, 5.0, 1.0), p.vote_count DESC LIMIT ?`, match, productId, productId, POST_LIMITS.similar).toArray()
  }
  if (title.trim().length < 2) return []
  return sql.exec<SimilarPost>(`SELECT p.id, p.slug, p.title, p.status, p.vote_count FROM fb_posts p ${joins}
    WHERE p.product_id = ? AND p.merged_into IS NULL AND p.title LIKE ? ESCAPE '\\' ${visible}
    ORDER BY p.vote_count DESC LIMIT ?`, productId, likePattern(title), POST_LIMITS.similar).toArray()
}

type AuthorRow = StaffAccount & { kind: 'visitor' | 'staff'; visitor_exists: number; visitor_name: string | null }
/** `forVisitorsOf`: the product's name when a visitor reads, null for staff (`staffName`). */
function author({ kind, visitor_exists, visitor_name, ...account }: AuthorRow, forVisitorsOf: string | null): Author {
  if (kind === 'staff') return { kind, name: staffName(account, forVisitorsOf), deleted: account.username === null }
  return visitor_exists ? { kind, name: visitor_name || 'Tamu', deleted: false } : { kind, name: 'Pengguna dihapus', deleted: true }
}

type CommentRow = AuthorRow & { id: number; post_id: number; parent_id: number | null; author_visitor_id: number | null; body: string; internal: number
  created_at: number; edited_at: number | null; deleted_at: number | null; replied: number }

/** One post by id or slug as `viewer` sees it, with its comments and those of the posts merged into it. */
export function getPost(sql: SqlStorage, productId: number, ref: { id: number } | { slug: string }, viewer: Viewer, now = Date.now()): PostDetail | null {
  const visible = viewer.kind === 'public' ? 'AND b.is_public = 1 AND pr.archived_at IS NULL' : ''
  const [column, value] = 'id' in ref ? ['p.id', ref.id] : ['p.slug', ref.slug]
  const visitorId = viewerId(sql, productId, viewer)
  const row = sql.exec<SummaryRow & PostRow & AuthorRow & { board_slug: string; board_name: string; board_public: number; product_name: string }>(`SELECT p.*, pr.name AS product_name,
      ${votedBy(visitorId)} AS voted, b.slug AS board_slug, b.name AS board_name, b.is_public AS board_public,
      CASE WHEN p.source IN ('staff', 'mcp') THEN 'staff' ELSE 'visitor' END AS kind, v.id IS NOT NULL AS visitor_exists, v.name AS visitor_name, u.username, u.display_name
    FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id JOIN fb_products pr ON pr.id = p.product_id
    LEFT JOIN fb_visitors v ON v.id = p.author_visitor_id LEFT JOIN users u ON u.id = p.author_user_id
    WHERE p.product_id = ? AND ${column} = ? ${visible}`, productId, value).toArray()[0]
  if (!row) return null
  const merged = sql.exec<{ id: number; slug: string; title: string }>('SELECT id, slug, title FROM fb_posts WHERE merged_into = ? ORDER BY id', row.id).toArray()
  const mergedInto = row.merged_into === null ? null
    : sql.exec<{ id: number; slug: string; title: string }>('SELECT id, slug, title FROM fb_posts WHERE id = ?', row.merged_into).one()
  const comments = sql.exec<CommentRow>(`SELECT c.id, c.post_id, c.parent_id, c.author_kind AS kind, c.author_visitor_id, c.body, c.internal,
      c.created_at, c.edited_at, c.deleted_at, v.id IS NOT NULL AS visitor_exists, v.name AS visitor_name, u.username, u.display_name,
      EXISTS (SELECT 1 FROM fb_comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL) AS replied
    FROM fb_comments c LEFT JOIN fb_visitors v ON v.id = c.author_visitor_id LEFT JOIN users u ON u.id = c.author_user_id
    WHERE c.post_id IN (SELECT id FROM fb_posts WHERE id = ? OR merged_into = ?) ${viewer.kind === 'public' ? 'AND c.internal = 0' : ''}
    ORDER BY c.created_at, c.id`, row.id, row.id).toArray()
  const forVisitorsOf = viewer.kind === 'public' ? row.product_name : null
  const own = (authorVisitor: number | null) => visitorId !== null && authorVisitor === visitorId
  return {
    id: row.id, product_id: row.product_id, board_id: row.board_id, slug: row.slug, title: row.title, body: row.body, excerpt: row.body.slice(0, 300), status: row.status,
    pinned: row.pinned === 1, vote_count: row.vote_count, comment_count: row.comment_count, source: row.source, merged_into: row.merged_into,
    created_at: row.created_at, status_changed_at: row.status_changed_at, voted: row.voted === 1,
    author: author(row, forVisitorsOf),
    board: { id: row.board_id, slug: row.board_slug, name: row.board_name, is_public: row.board_public === 1 },
    merged, merged_into_post: mergedInto,
    comments: comments.map((comment): Comment => ({
      id: comment.id, post_id: comment.post_id, parent_id: comment.parent_id, author: author(comment, forVisitorsOf),
      body: comment.deleted_at === null ? comment.body : '', internal: comment.internal === 1, created_at: comment.created_at,
      edited_at: comment.edited_at, deleted: comment.deleted_at !== null,
      mine: own(comment.author_visitor_id) && comment.kind === 'visitor' && comment.deleted_at === null && withinWindow(comment.created_at, now) && !comment.replied,
    })),
    editable: own(row.author_visitor_id) && !row.source.match(/staff|mcp/) && withinWindow(row.created_at, now) && !othersReacted(sql, row, visitorId!),
  }
}

/** The public roadmap: Direncanakan, Dikerjakan, and what was finished in the last 90 days. */
export function roadmap(sql: SqlStorage, productId: number, tokenHash: string | null, now = Date.now()): Record<'planned' | 'progress' | 'done', PostSummary[]> | null {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ? AND archived_at IS NULL', productId).toArray().length) return null
  const visitorId = tokenHash ? findVisitor(sql, productId, tokenHash)?.id ?? null : null
  const rows = sql.exec<SummaryRow>(`SELECT ${SUMMARY_COLUMNS}, ${votedBy(visitorId)} AS voted FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id
    WHERE p.product_id = ? AND p.merged_into IS NULL AND b.is_public = 1
      AND (p.status IN ('planned', 'progress') OR (p.status = 'done' AND p.status_changed_at > ?))
    ORDER BY p.vote_count DESC, p.id DESC LIMIT 300`, productId, now - 90 * 24 * 60 * 60 * 1000).toArray().map(toSummary)
  return { planned: rows.filter(row => row.status === 'planned'), progress: rows.filter(row => row.status === 'progress'), done: rows.filter(row => row.status === 'done') }
}

/** A product's public boards with their number of root posts (the portal's side list). */
import { feedbackCacheOf, setBounded } from './cache'

export function publicBoards(sql: SqlStorage, productId: number): { id: number; slug: string; name: string; description: string; accepts_posts: boolean; post_count: number }[] {
  const cache = feedbackCacheOf(sql)
  const cached = cache.boards.get(productId)
  if (cached) return cached
  const result = sql.exec<{ id: number; slug: string; name: string; description: string; accepts_posts: number; post_count: number }>(`SELECT b.id, b.slug, b.name,
      b.description, b.accepts_posts, (SELECT COUNT(*) FROM fb_posts p WHERE p.board_id = b.id AND p.merged_into IS NULL) AS post_count
    FROM fb_boards b JOIN fb_products pr ON pr.id = b.product_id WHERE b.product_id = ? AND b.is_public = 1 AND pr.archived_at IS NULL
    ORDER BY b.position, b.id`, productId).toArray().map(board => ({ ...board, accepts_posts: board.accepts_posts === 1 }))
  setBounded(cache.boards, productId, result)
  return result
}

/** Which of `ids` (root posts) a visitor has voted on, directly or through a post merged into them. */
export function votedIds(sql: SqlStorage, productId: number, tokenHash: string, ids: number[]): number[] {
  const visitor = findVisitor(sql, productId, tokenHash)
  if (!visitor || !ids.length) return []
  return sql.exec<{ id: number }>(`SELECT DISTINCT COALESCE(p.merged_into, p.id) AS id FROM fb_votes v JOIN fb_posts p ON p.id = v.post_id
    WHERE v.visitor_id = ? AND p.product_id = ? AND COALESCE(p.merged_into, p.id) IN (${ids.map(() => '?').join(',')})`, visitor.id, productId, ...ids)
    .toArray().map(row => row.id)
}

/**
 * Every public page of the live products, for `sitemap.xml`: each portal, its root posts on public boards, its
 * published articles in public collections, and its published changelog entries.
 */
export function sitemap(sql: SqlStorage): { slug: string; updated_at: number; pages: { path: string; updated_at: number }[] }[] {
  const products = sql.exec<{ id: number; slug: string; updated_at: number }>('SELECT id, slug, updated_at FROM fb_products WHERE archived_at IS NULL ORDER BY position, id').toArray()
  return products.map(product => ({
    slug: product.slug,
    updated_at: product.updated_at,
    pages: sql.exec<{ path: string; updated_at: number }>(`SELECT '/masukan/' || p.slug AS path, p.updated_at FROM fb_posts p JOIN fb_boards b ON b.id = p.board_id
        WHERE p.product_id = ? AND p.merged_into IS NULL AND b.is_public = 1
      UNION ALL SELECT '/bantuan/artikel/' || a.slug, a.updated_at FROM fb_articles a JOIN fb_collections c ON c.id = a.collection_id
        WHERE a.product_id = ? AND a.status = 'published' AND c.is_public = 1
      UNION ALL SELECT '/rilis/' || e.slug, e.updated_at FROM fb_changelog e WHERE e.product_id = ? AND e.status = 'published'
      LIMIT 10000`, product.id, product.id, product.id).toArray(),
  }))
}

// ---- Writes ----

/** A new post. A visitor posts on a public board that takes posts and votes for it at once; staff post anywhere, no vote. */
export function createPost(storage: Storage, productId: number, actor: Actor, input: PostInput, now = Date.now()): PostDetail | Fail {
  const { sql } = storage
  const board = sql.exec<{ is_public: number; accepts_posts: number }>('SELECT is_public, accepts_posts FROM fb_boards WHERE product_id = ? AND id = ?',
    productId, input.boardId).toArray()[0]
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return fail('missing')
  if (!board || (actor.kind === 'visitor' && !board.is_public)) return fail('board')
  if (actor.kind === 'visitor' && !board.accepts_posts) return fail('closed-board')
  return storage.transactionSync(() => {
    const visitor = actor.kind === 'visitor' ? actingVisitor(sql, productId, actor.tokenHash, now) : null
    if (visitor && 'error' in visitor) return visitor
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_posts (product_id, board_id, slug, title, body, status_changed_at, author_visitor_id,
        author_user_id, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    productId, input.boardId, freeSlug(sql, 'fb_posts', productId, input.title, 'masukan'), input.title, input.body, now,
    visitor?.id ?? null, actor.kind === 'staff' ? actor.userId : null, actor.source, now, now).one()
    if (visitor) {
      sql.exec('INSERT INTO fb_votes (post_id, visitor_id, created_at) VALUES (?, ?, ?)', id, visitor.id, now)
      recount(sql, id)
    }
    return getPost(sql, productId, { id }, actor.kind === 'visitor' ? { kind: 'public', tokenHash: actor.tokenHash } : { kind: 'staff' }, now)!
  })
}

/** The post a visitor wrote, if they may still change it; otherwise why not. */
function ownPost(sql: SqlStorage, productId: number, tokenHash: string, id: number, now: number): PostRow | Fail {
  const post = findPost(sql, productId, id, 'public')
  const visitor = findVisitor(sql, productId, tokenHash)
  if (!post || !visitor || post.author_visitor_id !== visitor.id || post.source === 'staff' || post.source === 'mcp') return fail('missing')
  if (!withinWindow(post.created_at, now) || othersReacted(sql, post, visitor.id)) return fail('too-late')
  return post
}

export function updateOwnPost(storage: Storage, productId: number, tokenHash: string, id: number, patch: OwnPostPatch, now = Date.now()): PostDetail | Fail {
  const post = ownPost(storage.sql, productId, tokenHash, id, now)
  if ('error' in post) return post
  storage.sql.exec('UPDATE fb_posts SET title = ?, body = ?, updated_at = ? WHERE id = ?', patch.title, patch.body, now, id)
  return getPost(storage.sql, productId, { id }, { kind: 'public', tokenHash }, now)!
}

export function deleteOwnPost(storage: Storage, productId: number, tokenHash: string, id: number, now = Date.now()): { deleted: true } | Fail {
  const post = ownPost(storage.sql, productId, tokenHash, id, now)
  if ('error' in post) return post
  storage.transactionSync(() => removePost(storage.sql, post))
  return { deleted: true }
}

/** Deletes a post with its votes and comments. Posts merged into it come back as roots with their own votes. */
function removePost(sql: SqlStorage, post: PostRow) {
  const children = sql.exec<{ id: number }>('SELECT id FROM fb_posts WHERE merged_into = ?', post.id).toArray()
  sql.exec('UPDATE fb_posts SET merged_into = NULL WHERE merged_into = ?', post.id)
  sql.exec('DELETE FROM fb_posts WHERE id = ?', post.id)
  for (const child of children) recount(sql, child.id)
  if (post.merged_into !== null) recount(sql, post.merged_into)
}

/** A staff change of status, board, pin, title, or body. The board must be the product's. */
export function staffUpdatePost(storage: Storage, productId: number, id: number, patch: StaffPostPatch, now = Date.now()): PostDetail | Fail {
  const { sql } = storage
  const post = findPost(sql, productId, id, 'staff')
  if (!post) return fail('missing')
  if (patch.boardId !== undefined && !sql.exec('SELECT 1 FROM fb_boards WHERE product_id = ? AND id = ?', productId, patch.boardId).toArray().length) return fail('board')
  const statusChanged = patch.status !== undefined && patch.status !== post.status
  sql.exec(`UPDATE fb_posts SET status = ?, status_changed_at = ?, board_id = ?, pinned = ?, title = ?, body = ?, updated_at = ? WHERE id = ?`,
    patch.status ?? post.status, statusChanged ? now : post.status_changed_at, patch.boardId ?? post.board_id,
    patch.pinned === undefined ? post.pinned : Number(patch.pinned), patch.title ?? post.title, patch.body ?? post.body, now, id)
  return getPost(sql, productId, { id }, { kind: 'staff' }, now)!
}

/** Moves several posts of the product to one status or board at once; ids of other products are skipped. */
export function bulkUpdatePosts(storage: Storage, productId: number, ids: number[], change: { status?: PostStatus; boardId?: number }, now = Date.now()): { updated: number } | Fail {
  const { sql } = storage
  if (change.boardId !== undefined && !sql.exec('SELECT 1 FROM fb_boards WHERE product_id = ? AND id = ?', productId, change.boardId).toArray().length) return fail('board')
  return storage.transactionSync(() => {
    let updated = 0
    for (const id of new Set(ids)) {
      const post = findPost(sql, productId, id, 'staff')
      if (!post) continue
      const status = change.status ?? post.status
      sql.exec('UPDATE fb_posts SET status = ?, status_changed_at = ?, board_id = ?, updated_at = ? WHERE id = ?',
        status, status !== post.status ? now : post.status_changed_at, change.boardId ?? post.board_id, now, id)
      updated++
    }
    return { updated }
  })
}

export function staffDeletePost(storage: Storage, productId: number, id: number): { deleted: true } | Fail {
  const post = findPost(storage.sql, productId, id, 'staff')
  if (!post) return fail('missing')
  storage.transactionSync(() => removePost(storage.sql, post))
  return { deleted: true }
}

/**
 * Toggles a visitor's vote. Voting on a merged post votes on its root; a visitor who voted on the root or on any post
 * merged into it has voted, and toggling off removes all those votes.
 */
export function toggleVote(storage: Storage, productId: number, tokenHash: string, id: number, now = Date.now()): { voted: boolean; vote_count: number } | Fail {
  const { sql } = storage
  const post = findPost(sql, productId, id, 'public')
  if (!post) return fail('missing')
  const root = post.merged_into ?? post.id
  return storage.transactionSync(() => {
    const visitor = actingVisitor(sql, productId, tokenHash, now)
    if ('error' in visitor) return visitor
    const family = 'SELECT id FROM fb_posts WHERE id = ? OR merged_into = ?'
    const removed = sql.exec(`DELETE FROM fb_votes WHERE visitor_id = ? AND post_id IN (${family}) RETURNING post_id`, visitor.id, root, root).toArray().length
    if (!removed) sql.exec('INSERT INTO fb_votes (post_id, visitor_id, created_at) VALUES (?, ?, ?)', root, visitor.id, now)
    recount(sql, root)
    return { voted: !removed, vote_count: sql.exec<{ vote_count: number }>('SELECT vote_count FROM fb_posts WHERE id = ?', root).one().vote_count }
  })
}

/**
 * A comment on a post (a merged post's comments go to its root). One level of replies: a reply to a reply answers its
 * top comment. Visitors write on public posts only and never internal notes or replies to them.
 */
export function addComment(storage: Storage, productId: number, actor: Actor, postId: number, input: CommentInput, now = Date.now()): Comment | Fail {
  const { sql } = storage
  const post = findPost(sql, productId, postId, actor.kind === 'visitor' ? 'public' : 'staff')
  if (!post) return fail('missing')
  if (actor.kind === 'visitor' && input.internal) return fail('missing')
  const root = post.merged_into ?? post.id
  let target = root
  let parentId: number | null = null
  if (input.parentId !== null) {
    const parent = sql.exec<{ id: number; post_id: number; parent_id: number | null; internal: number }>(`SELECT c.id, c.post_id, c.parent_id, c.internal
      FROM fb_comments c JOIN fb_posts p ON p.id = c.post_id WHERE c.id = ? AND (p.id = ? OR p.merged_into = ?) AND c.deleted_at IS NULL`,
    input.parentId, root, root).toArray()[0]
    if (!parent || (actor.kind === 'visitor' && parent.internal)) return fail('parent')
    parentId = parent.parent_id ?? parent.id
    target = parent.post_id
  }
  return storage.transactionSync(() => {
    const visitor = actor.kind === 'visitor' ? actingVisitor(sql, productId, actor.tokenHash, now) : null
    if (visitor && 'error' in visitor) return visitor
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_comments (post_id, parent_id, author_kind, author_visitor_id, author_user_id, body, internal, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, target, parentId, actor.kind, visitor?.id ?? null, actor.kind === 'staff' ? actor.userId : null,
    input.body, Number(input.internal), now).one()
    recount(sql, root)
    sql.exec('UPDATE fb_posts SET updated_at = ? WHERE id = ?', now, root)
    const viewer: Viewer = actor.kind === 'visitor' ? { kind: 'public', tokenHash: actor.tokenHash } : { kind: 'staff' }
    return getPost(sql, productId, { id: root }, viewer, now)!.comments.find(comment => comment.id === id)!
  })
}

type CommentRef = { id: number; post_id: number; root: number; author_kind: 'visitor' | 'staff'; author_visitor_id: number | null; author_user_id: number | null; created_at: number; replied: number }

function findComment(sql: SqlStorage, productId: number, id: number, viewer: Viewer['kind']): CommentRef | null {
  const visible = viewer === 'public' ? 'AND c.internal = 0 AND b.is_public = 1 AND pr.archived_at IS NULL' : ''
  return sql.exec<CommentRef>(`SELECT c.id, c.post_id, COALESCE(p.merged_into, p.id) AS root, c.author_kind, c.author_visitor_id, c.author_user_id, c.created_at,
      EXISTS (SELECT 1 FROM fb_comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL) AS replied
    FROM fb_comments c JOIN fb_posts p ON p.id = c.post_id JOIN fb_boards b ON b.id = p.board_id JOIN fb_products pr ON pr.id = p.product_id
    WHERE c.id = ? AND p.product_id = ? AND c.deleted_at IS NULL ${visible}`, id, productId).toArray()[0] ?? null
}

/** A visitor's own comment within 15 minutes and before anyone replied, or a staff member's own comment at any time. */
function editableComment(sql: SqlStorage, productId: number, actor: Actor, id: number, now: number): CommentRef | Fail {
  const comment = findComment(sql, productId, id, actor.kind === 'visitor' ? 'public' : 'staff')
  if (!comment) return fail('missing')
  if (actor.kind === 'staff') return comment.author_kind === 'staff' && comment.author_user_id === actor.userId ? comment : fail('missing')
  const visitor = findVisitor(sql, productId, actor.tokenHash)
  if (comment.author_kind !== 'visitor' || !visitor || comment.author_visitor_id !== visitor.id) return fail('missing')
  return withinWindow(comment.created_at, now) && !comment.replied ? comment : fail('too-late')
}

export function updateComment(storage: Storage, productId: number, actor: Actor, id: number, body: string, now = Date.now()): { id: number; body: string; edited_at: number } | Fail {
  const comment = editableComment(storage.sql, productId, actor, id, now)
  if ('error' in comment) return comment
  storage.sql.exec('UPDATE fb_comments SET body = ?, edited_at = ? WHERE id = ?', body, now, id)
  return { id, body, edited_at: now }
}

/**
 * Deletes a comment: its own author (as for editing), or any staff member for any comment. A comment with replies
 * keeps its place as "Komentar dihapus".
 */
export function deleteComment(storage: Storage, productId: number, actor: Actor, id: number, now = Date.now()): { deleted: true } | Fail {
  const { sql } = storage
  const comment = actor.kind === 'staff' ? findComment(sql, productId, id, 'staff') ?? fail('missing') : editableComment(sql, productId, actor, id, now)
  if ('error' in comment) return comment
  storage.transactionSync(() => {
    if (comment.replied) sql.exec("UPDATE fb_comments SET deleted_at = ?, body = '' WHERE id = ?", now, id)
    else sql.exec('DELETE FROM fb_comments WHERE id = ?', id)
    recount(sql, comment.root)
  })
  return { deleted: true }
}

/**
 * Folds a duplicate into another post. `merged_into` always names a root: merging into a merged post uses its root,
 * and posts merged into the duplicate move to that root. Votes and comments stay where they were made.
 */
export function mergePost(storage: Storage, productId: number, duplicateId: number, targetId: number, now = Date.now()): PostDetail | Fail {
  const { sql } = storage
  const duplicate = findPost(sql, productId, duplicateId, 'staff')
  const target = findPost(sql, productId, targetId, 'staff')
  if (!duplicate || !target) return fail('missing')
  const root = target.merged_into ?? target.id
  if (root === duplicate.id || root === duplicate.merged_into) return fail('same')
  storage.transactionSync(() => {
    sql.exec('UPDATE fb_posts SET merged_into = ?, updated_at = ? WHERE merged_into = ?', root, now, duplicate.id)
    sql.exec('UPDATE fb_posts SET merged_into = ?, updated_at = ? WHERE id = ?', root, now, duplicate.id)
    recount(sql, duplicate.id)
    recount(sql, root)
    if (duplicate.merged_into !== null) recount(sql, duplicate.merged_into)
  })
  return getPost(sql, productId, { id: root }, { kind: 'staff' }, now)!
}

/** Takes a merged post out again: it gets back exactly the votes and comments made on it. */
export function unmergePost(storage: Storage, productId: number, id: number, now = Date.now()): PostDetail | Fail {
  const { sql } = storage
  const post = findPost(sql, productId, id, 'staff')
  if (!post) return fail('missing')
  if (post.merged_into === null) return fail('same')
  storage.transactionSync(() => {
    sql.exec('UPDATE fb_posts SET merged_into = NULL, updated_at = ? WHERE id = ?', now, id)
    recount(sql, id)
    recount(sql, post.merged_into!)
  })
  return getPost(sql, productId, { id }, { kind: 'staff' }, now)!
}
