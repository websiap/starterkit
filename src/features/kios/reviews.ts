// Reviews (SPEC 19), Durable Object only. A product keeps the number and sum of its shown reviews, changed in the same
// write as the review, so cards and pages never count rows.
import { reserveAttemptKeys } from '@/features/auth/server'
import { buyerEmail } from './buyers'
import { REVIEW_LIMITS, REVIEW_MESSAGES, type AdminReview, type PublicReview, type ReviewFilter, type ReviewInput, type ReviewList, type ReviewPage } from './review'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { id: number; product_id: number; rating: number; body: string; name: string; reply: string; hidden: number; created_at: number }
type Refused = { ok: false; error: string; status: 429 }

const COLUMNS = 'id, product_id, rating, body, name, reply, hidden, created_at'
const view = (r: Row): PublicReview => ({ id: r.id, rating: r.rating, body: r.body, name: r.name, reply: r.reply, at: r.created_at })

/** Moves a product's number and sum from one shown rating to another; null: not shown, or no review. */
function tally(sql: SqlStorage, productId: number, before: number | null, after: number | null) {
  const count = (after === null ? 0 : 1) - (before === null ? 0 : 1), sum = (after ?? 0) - (before ?? 0)
  if (count || sum) sql.exec('UPDATE kios_products SET review_count = review_count + ?, review_sum = review_sum + ? WHERE id = ?', count, sum, productId)
}
const shownRating = (r: Row | undefined) => (r && !r.hidden ? r.rating : null)

const ownReview = (sql: SqlStorage, productId: number, email: string) =>
  sql.exec<Row>(`SELECT ${COLUMNS} FROM kios_reviews WHERE product_id = ? AND email = ?`, productId, email).toArray()[0]

/** Writes or replaces the session's review. Null: this session did not buy the product, or it takes no reviews (TC-37). */
export function saveReview(storage: Storage, hash: string | null, code: string, input: ReviewInput, clientKey: string): { ok: true } | Refused | null {
  return storage.transactionSync(() => {
    const { sql } = storage, now = Date.now()
    const email = buyerEmail(sql, hash)
    if (!email) return null
    const bought = sql.exec<{ product_id: number; order_id: number }>(`SELECT p.id AS product_id, o.id AS order_id FROM kios_orders o
      JOIN kios_order_items i ON i.order_id = o.id JOIN kios_products p ON p.id = i.product_id
      WHERE o.email = ? AND o.status = 'paid' AND p.code = ? AND p.show_reviews = 1 ORDER BY o.id DESC LIMIT 1`, email, code).toArray()[0]
    if (!bought) return null
    if (reserveAttemptKeys(sql, [[`kios-review:${clientKey}`, REVIEW_LIMITS.client]])) return { ok: false, error: REVIEW_MESSAGES.limited, status: 429 }
    const before = ownReview(sql, bought.product_id, email)
    // A review the creator hid stays hidden when the buyer changes it, or deletes it and writes a new one.
    const hidden = before ? before.hidden === 1 : sql.exec('DELETE FROM kios_review_holds WHERE product_id = ? AND email = ? RETURNING 1', bought.product_id, email).toArray().length > 0
    if (before) sql.exec('UPDATE kios_reviews SET rating = ?, body = ?, name = ?, updated_at = ? WHERE id = ?', input.rating, input.body, input.name, now, before.id)
    else sql.exec('INSERT INTO kios_reviews (product_id, order_id, email, rating, body, name, hidden, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      bought.product_id, bought.order_id, email, input.rating, input.body, input.name, hidden ? 1 : 0, now, now)
    tally(sql, bought.product_id, shownRating(before), hidden ? null : input.rating)
    return { ok: true }
  })
}

/** Deletes the session's own review for good, also when the product takes no reviews any more. Null: there is none. */
export function deleteReview(sql: SqlStorage, hash: string | null, code: string): { ok: true } | null {
  const email = buyerEmail(sql, hash)
  const product = email ? sql.exec<{ id: number }>('SELECT id FROM kios_products WHERE code = ?', code).toArray()[0] : undefined
  const review = product && ownReview(sql, product.id, email!)
  if (!review) return null
  sql.exec('DELETE FROM kios_reviews WHERE id = ?', review.id)
  if (review.hidden) sql.exec('INSERT OR IGNORE INTO kios_review_holds (product_id, email) VALUES (?, ?)', review.product_id, email!)
  tally(sql, review.product_id, shownRating(review), null)
  return { ok: true }
}

/** Shown reviews, newest first, those before an id; one row more than asked tells whether more follow. */
export function shownReviews(sql: SqlStorage, productId: number, limit: number, before: number | null): ReviewPage {
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM kios_reviews WHERE product_id = ? AND hidden = 0 AND id < ? ORDER BY id DESC LIMIT ?`,
    productId, before ?? Number.MAX_SAFE_INTEGER, limit + 1).toArray()
  const items = rows.slice(0, limit).map(view)
  return { items, next: rows.length > limit ? items.at(-1)!.id : null }
}

/** /admin/ulasan. */
export function listReviews(sql: SqlStorage, f: ReviewFilter): ReviewList {
  const where = ['1 = 1'], args: number[] = []
  if (f.tab !== 'all') { where.push('r.hidden = ?'); args.push(f.tab === 'hidden' ? 1 : 0) }
  if (f.product) { where.push('r.product_id = ?'); args.push(f.product) }
  if (f.rating) { where.push('r.rating = ?'); args.push(f.rating) }
  const clause = `WHERE ${where.join(' AND ')}`
  const items = sql.exec<Row & { title: string; email: string; number: string }>(`SELECT r.id, r.product_id, r.rating, r.body, r.name, r.reply, r.hidden, r.created_at, r.email, p.title, o.number
    FROM kios_reviews r JOIN kios_products p ON p.id = r.product_id JOIN kios_orders o ON o.id = r.order_id ${clause} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
  ...args, REVIEW_LIMITS.adminPage, (f.page - 1) * REVIEW_LIMITS.adminPage).toArray()
    .map((r): AdminReview => ({ ...view(r), productId: r.product_id, title: r.title, email: r.email, orderNumber: r.number, hidden: r.hidden === 1 }))
  return {
    items, total: sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kios_reviews r ${clause}`, ...args).one().n,
    products: sql.exec<{ id: number; title: string }>('SELECT id, title FROM kios_products WHERE id IN (SELECT product_id FROM kios_reviews) ORDER BY title, id').toArray(),
  }
}

/** The creator hides, shows, or replies. Null: no such review. */
export function changeReview(sql: SqlStorage, id: number, change: { hidden?: boolean; reply?: string }): { ok: true } | null {
  const r = sql.exec<Row>(`SELECT ${COLUMNS} FROM kios_reviews WHERE id = ?`, id).toArray()[0]
  if (!r) return null
  if (change.hidden !== undefined) {
    sql.exec('UPDATE kios_reviews SET hidden = ? WHERE id = ?', change.hidden ? 1 : 0, id)
    tally(sql, r.product_id, shownRating(r), change.hidden ? null : r.rating)
  }
  if (change.reply !== undefined) sql.exec('UPDATE kios_reviews SET reply = ?, replied_at = ? WHERE id = ?', change.reply, change.reply ? Date.now() : null, id)
  return { ok: true }
}
