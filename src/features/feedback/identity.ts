// Who a visitor is beyond a guest token (docs/feedback/SPEC.md, "SSO" and "Removing data"): identify through the
// product's SSO, sign out, and an admin deleting a visitor's data. Runs only inside the Durable Object; the Worker
// verifies the SSO token (`sso.ts`) and passes its claims.
import { recountArticle } from './help'
import { dropConversationJobs } from './jobs'
import { changed } from './live'
import { recount } from './posts'
import { findVisitor } from './visitors'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/** What a product's SSO token says about its user. */
export type SsoClaims = { sub: string; name: string; email: string; avatar: string }

/** Recounts posts (and the roots they are merged into) and articles whose votes moved or went. */
function recountVotes(sql: SqlStorage, postIds: number[], articleIds: number[]) {
  const roots = new Set<number>()
  for (const id of postIds) {
    roots.add(id)
    const merged = sql.exec<{ merged_into: number | null }>('SELECT merged_into FROM fb_posts WHERE id = ?', id).toArray()[0]?.merged_into
    if (merged) roots.add(merged)
  }
  for (const id of roots) recount(sql, id)
  for (const id of new Set(articleIds)) recountArticle(sql, id)
}

const votedPosts = (sql: SqlStorage, visitorIds: number[]) => sql.exec<{ post_id: number }>(
  `SELECT post_id FROM fb_votes WHERE visitor_id IN (${visitorIds.map(() => '?').join(',')})`, ...visitorIds).toArray().map(row => row.post_id)
const votedArticles = (sql: SqlStorage, visitorIds: number[]) => sql.exec<{ article_id: number }>(
  `SELECT article_id FROM fb_article_votes WHERE visitor_id IN (${visitorIds.map(() => '?').join(',')})`, ...visitorIds).toArray().map(row => row.article_id)

/** Moves everything guest `from` made to visitor `to` (same product): rows by update, votes by insert-or-ignore. */
function claim(sql: SqlStorage, from: number, to: number, now: number) {
  const posts = votedPosts(sql, [from])
  const articles = votedArticles(sql, [from])
  const conversations = sql.exec<{ id: number }>('UPDATE fb_conversations SET visitor_id = ?, last_seq = last_seq + 1 WHERE visitor_id = ? RETURNING id', to, from).toArray()
  for (const { id } of conversations) changed(sql, id)
  sql.exec('UPDATE fb_posts SET author_visitor_id = ? WHERE author_visitor_id = ?', to, from)
  sql.exec('UPDATE fb_comments SET author_visitor_id = ? WHERE author_visitor_id = ?', to, from)
  sql.exec('INSERT OR IGNORE INTO fb_votes (post_id, visitor_id, created_at) SELECT post_id, ?, created_at FROM fb_votes WHERE visitor_id = ?', to, from)
  sql.exec('DELETE FROM fb_votes WHERE visitor_id = ?', from)
  sql.exec(`INSERT OR IGNORE INTO fb_article_votes (article_id, visitor_id, helpful, created_at)
    SELECT article_id, ?, helpful, created_at FROM fb_article_votes WHERE visitor_id = ?`, to, from)
  sql.exec('DELETE FROM fb_article_votes WHERE visitor_id = ?', from)
  sql.exec('UPDATE fb_visitor_tokens SET visitor_id = ? WHERE visitor_id = ?', to, from)
  sql.exec('UPDATE fb_visitors SET merged_into = ?, last_seen_at = ? WHERE id = ?', to, now, from)
  recountVotes(sql, posts, articles)
}

/**
 * Binds the browser's token to the product's user `claims.sub` (made on first sight, profile refreshed). A guest's
 * data in this browser moves to that user in the same write; a token of another identified user moves over without
 * it. The user's tokens in other browsers stay. Null when the product is missing or archived.
 */
export function identify(storage: Storage, productId: number, tokenHash: string, claims: SsoClaims, now = Date.now()):
  { visitor: { id: number; name: string }; claimed: boolean } | null {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ? AND archived_at IS NULL', productId).toArray().length) return null
  return storage.transactionSync(() => {
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_visitors (product_id, kind, external_id, name, email, avatar_url, created_at, last_seen_at)
      VALUES (?, 'sso', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(product_id, external_id) DO UPDATE SET name = excluded.name, email = excluded.email, avatar_url = excluded.avatar_url,
        last_seen_at = excluded.last_seen_at
      RETURNING id`, productId, claims.sub, claims.name, claims.email, claims.avatar, now, now).one()
    const current = findVisitor(sql, productId, tokenHash)
    let claimed = false
    if (!current) {
      sql.exec('INSERT INTO fb_visitor_tokens (token_hash, visitor_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)', tokenHash, id, now, now)
    } else if (current.id !== id && current.kind === 'guest') {
      claim(sql, current.id, id, now)
      claimed = true
    } else if (current.id !== id) {
      sql.exec('UPDATE fb_visitor_tokens SET visitor_id = ? WHERE token_hash = ?', id, tokenHash)
    }
    return { visitor: { id, name: claims.name }, claimed }
  })
}

/** Forgets this browser's token: its next write starts a new guest. */
export function logout(sql: SqlStorage, productId: number, tokenHash: string): { signedOut: boolean } {
  const visitor = findVisitor(sql, productId, tokenHash)
  if (visitor) sql.exec('DELETE FROM fb_visitor_tokens WHERE token_hash = ?', tokenHash)
  return { signedOut: visitor !== null }
}

/**
 * "Hapus data pengguna" (admin): deletes a visitor of the product and the guests merged into them, with their
 * tokens, conversations (messages, jobs), votes and article answers (counts recomputed). Their posts and comments stay
 * with no author ("Pengguna dihapus"); a post's `conversation_id` that pointed to one of their conversations becomes
 * NULL (the foreign key). Returns the deleted visitor ids (to close their sockets), or null when missing.
 */
export function deleteVisitor(storage: Storage, productId: number, visitorId: number): { visitorIds: number[] } | null {
  const { sql } = storage
  if (!sql.exec('SELECT 1 FROM fb_visitors WHERE id = ? AND product_id = ?', visitorId, productId).toArray().length) return null
  return storage.transactionSync(() => {
    const ids = [visitorId, ...sql.exec<{ id: number }>(`WITH RECURSIVE merged(id) AS (SELECT id FROM fb_visitors WHERE merged_into = ?
      UNION SELECT v.id FROM fb_visitors v JOIN merged ON v.merged_into = merged.id) SELECT id FROM merged`, visitorId).toArray().map(row => row.id)]
    const marks = ids.map(() => '?').join(',')
    const posts = votedPosts(sql, ids)
    const articles = votedArticles(sql, ids)
    for (const { id } of sql.exec<{ id: number }>(`SELECT id FROM fb_conversations WHERE visitor_id IN (${marks})`, ...ids).toArray()) dropConversationJobs(sql, id)
    sql.exec(`DELETE FROM fb_conversations WHERE visitor_id IN (${marks})`, ...ids)
    sql.exec(`UPDATE fb_visitors SET merged_into = NULL WHERE id IN (${marks})`, ...ids)
    sql.exec(`DELETE FROM fb_visitors WHERE id IN (${marks})`, ...ids)
    recountVotes(sql, posts, articles)
    return { visitorIds: ids }
  })
}
