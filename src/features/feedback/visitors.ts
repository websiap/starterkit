// Visitors of a product (never starter accounts) and their browser tokens (docs/feedback/SPEC.md, "Visitor identity").
// Runs only inside the Durable Object. Tokens arrive already hashed with the product id (`visitorTokenHash`), so a
// token of another product never matches and never clashes.

/** `last_seen_at` is written at most this often per token, so most visitor requests stay reads. */
export const SEEN_INTERVAL_MS = 60 * 60 * 1000

export type VisitorRef = { id: number; kind: 'guest' | 'sso' }

/** The visitor a token belongs to in this product, or null. A read: it never creates one. */
export function findVisitor(sql: SqlStorage, productId: number, tokenHash: string): VisitorRef | null {
  return sql.exec<VisitorRef>(`SELECT v.id, v.kind FROM fb_visitor_tokens t JOIN fb_visitors v ON v.id = t.visitor_id
    WHERE t.token_hash = ? AND v.product_id = ?`, tokenHash, productId).toArray()[0] ?? null
}

/**
 * The visitor behind a token on a write: the one it already belongs to, or a new guest registered with it. Call it
 * inside the write method that needs it (a retried first write finds the guest the first one made).
 */
export function ensureVisitor(sql: SqlStorage, productId: number, tokenHash: string, now = Date.now()): VisitorRef {
  const found = findVisitor(sql, productId, tokenHash)
  if (found) {
    sql.exec('UPDATE fb_visitor_tokens SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at <= ?', now, tokenHash, now - SEEN_INTERVAL_MS)
    sql.exec('UPDATE fb_visitors SET last_seen_at = ? WHERE id = ? AND last_seen_at <= ?', now, found.id, now - SEEN_INTERVAL_MS)
    return found
  }
  const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_visitors (product_id, kind, created_at, last_seen_at) VALUES (?, 'guest', ?, ?) RETURNING id`,
    productId, now, now).one()
  sql.exec('INSERT INTO fb_visitor_tokens (token_hash, visitor_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)', tokenHash, id, now, now)
  return { id, kind: 'guest' }
}
