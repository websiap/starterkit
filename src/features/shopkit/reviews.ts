// Reviews (Durable Object only; from `usecase/kioslink`). The order's secret is the proof of purchase. A product keeps the
// number and sum of its shown reviews, changed in the same write as the review, so cards and pages never count rows.
import { reserveAttemptKeys } from '@/features/auth/server'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { PaymentStatus, ShippingStatus } from './order'
import { refreshStars, setBounded, storefrontCacheOf } from './cache'
import { REVIEW_CLOSED, REVIEW_LIMITS, reviewOpensAt, reviewTotal, type AdminReview, type HideReason, type OrderReview, type PublicReview, type ReviewAction, type ReviewInput, type ReviewList, type ReviewPage, type ReviewTotal, type StoreReviews } from './review'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Row = { id: number; product_id: number; rating: number; hidden_at: number | null; deleted_at: number | null }
type Refused = { status: 404 | 409 | 429; error: string }

const MISSING = { status: 404 as const, error: 'Pesanan tidak ditemukan.' }
export const reviewsOn = (sql: SqlStorage) => getSetting(sql, 'shopkit.reviews') === true

/** Moves a product's number and sum from one shown rating to another; null: not shown, or no review. */
function tally(sql: SqlStorage, productId: number, before: number | null, after: number | null) {
  const count = (after === null ? 0 : 1) - (before === null ? 0 : 1), sum = (after ?? 0) - (before ?? 0)
  if (count || sum) sql.exec('UPDATE shopkit_products SET review_count = review_count + ?, review_sum = review_sum + ? WHERE id = ?', count, sum, productId)
}
/** Runs a change to one product's reviews, then shows it in the cached pages. */
function changed<T extends object | null>(storage: Storage, run: (touch: (productId: number) => void) => T): T {
  let productId: number | null = null
  const result = storage.transactionSync(() => run((id) => { productId = id }))
  if (productId !== null) {
    const p = storage.sql.exec<{ slug: string; review_count: number; review_sum: number }>('SELECT slug, review_count, review_sum FROM shopkit_products WHERE id = ?', productId).one()
    refreshStars(storage.sql, p.slug, reviewTotal(p.review_count, p.review_sum))
  }
  return result
}
const shownRating = (row: Row | undefined) => (row && row.hidden_at === null && row.deleted_at === null ? row.rating : null)

type OrderKey = { id: number; payment_status: PaymentStatus; shipping_status: ShippingStatus }
/** The order's products (not refunded alone), each with whether it may be reviewed now, and the review it has. */
function products(sql: SqlStorage, order: OrderKey, now: number) {
  const opensAt = reviewOpensAt({ payment: order.payment_status, shipping: order.shipping_status,
    lastShipment: sql.exec<{ at: number | null }>('SELECT max(created_at) AS at FROM shopkit_shipments WHERE order_id = ?', order.id).one().at })
  const open = opensAt !== null && now >= opensAt
  return sql.exec<{ product_id: number; code: string; name: string; image: string | null; visibility: string; kept: number; review_id: number | null; rating: number; body: string; review_name: string; reply: string; hidden_at: number | null; deleted_at: number | null }>(
    `SELECT i.product_id, p.code, i.name, i.image, p.visibility, max(i.refund_amount IS NULL) AS kept, min(i.position) AS position,
      r.id AS review_id, r.rating, r.body, r.name AS review_name, r.reply, r.hidden_at, r.deleted_at
    FROM shopkit_order_items i JOIN shopkit_products p ON p.id = i.product_id
    LEFT JOIN shopkit_reviews r ON r.order_id = i.order_id AND r.product_id = i.product_id
    WHERE i.order_id = ? GROUP BY i.product_id ORDER BY position`, order.id).toArray()
    // A review that exists may always be changed or deleted; a new one needs an open order and a product still in the store.
    .map((row) => ({ ...row, exists: row.review_id !== null && row.deleted_at === null, writable: open && row.kept === 1 && row.visibility !== 'hidden' }))
}

/** Beri Ulasan on the invoice page: what the buyer wrote or may write. Empty while the feature is off. */
export function orderReviews(sql: SqlStorage, order: OrderKey, now = Date.now()): OrderReview[] {
  if (!reviewsOn(sql)) return []
  return products(sql, order, now).filter((p) => p.exists || p.writable).map((p) => ({ code: p.code, name: p.name, image: p.image,
    review: p.exists ? { rating: p.rating, body: p.body, name: p.review_name, reply: p.reply, hidden: p.hidden_at !== null } : null }))
}

const orderOf = (sql: SqlStorage, number: string, secret: string) => {
  const row = sql.exec<OrderKey & { secret: string }>('SELECT id, secret, payment_status, shipping_status FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  return row && secret && row.secret === secret ? row : null
}

/** Writes or replaces the review of one product by whoever holds the order's secret. */
export function saveReview(storage: Storage, number: string, secret: string, code: string, input: ReviewInput, clientKey: string): { ok: true } | Refused {
  const { sql } = storage
  return changed<{ ok: true } | Refused>(storage, (touch) => {
    if (!reviewsOn(sql)) return MISSING
    const limited = reserveAttemptKeys(sql, [[`shopkit-review:${clientKey}`, REVIEW_LIMITS.client]])
    if (limited) return { status: 429, error: limited.error }
    const now = Date.now(), order = orderOf(sql, number, secret)
    const product = order && products(sql, order, now).find((p) => p.code === code)
    if (!product) return MISSING
    if (!product.exists && !product.writable) return { status: 409, error: REVIEW_CLOSED }
    const before = sql.exec<Row>('SELECT id, product_id, rating, hidden_at, deleted_at FROM shopkit_reviews WHERE order_id = ? AND product_id = ?', order!.id, product.product_id).toArray()[0]
    // Hidden stays hidden: when the buyer changes it, and when they deleted it and write again.
    if (before) {
      sql.exec(`UPDATE shopkit_reviews SET rating = ?, body = ?, name = ?, updated_at = ?, created_at = iif(deleted_at IS NULL, created_at, ?), deleted_at = NULL WHERE id = ?`,
        input.rating, input.body, input.name, now, now, before.id)
    } else {
      sql.exec('INSERT INTO shopkit_reviews (product_id, order_id, rating, body, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        product.product_id, order!.id, input.rating, input.body, input.name, now, now)
    }
    tally(sql, product.product_id, shownRating(before), before?.hidden_at ? null : input.rating)
    touch(product.product_id)
    return { ok: true }
  })
}

/** Deletes the buyer's own review, whatever became of the order. Of a hidden one an empty row stays, so it cannot come back shown. */
export function deleteReview(storage: Storage, number: string, secret: string, code: string): { ok: true } | Refused {
  const { sql } = storage
  return changed<{ ok: true } | Refused>(storage, (touch) => {
    const order = reviewsOn(sql) ? orderOf(sql, number, secret) : null
    const row = order && sql.exec<Row>(`SELECT r.id, r.product_id, r.rating, r.hidden_at, r.deleted_at FROM shopkit_reviews r JOIN shopkit_products p ON p.id = r.product_id
      WHERE r.order_id = ? AND p.code = ? AND r.deleted_at IS NULL`, order.id, code).toArray()[0]
    if (!row) return { status: 404, error: 'Ulasan tidak ditemukan.' }
    if (row.hidden_at === null) sql.exec('DELETE FROM shopkit_reviews WHERE id = ?', row.id)
    else sql.exec(`UPDATE shopkit_reviews SET rating = 0, body = '', name = '', reply = '', replied_at = NULL, deleted_at = ? WHERE id = ?`, Date.now(), row.id)
    tally(sql, row.product_id, shownRating(row), null)
    touch(row.product_id)
    return { ok: true }
  })
}

type PublicRow = { id: number; rating: number; body: string; name: string; reply: string; created_at: number }
/** Shown reviews, newest first, those before an id; one row more than asked tells whether more follow. */
function shown(sql: SqlStorage, productId: number, limit: number, before: number | null): ReviewPage {
  const rows = sql.exec<PublicRow>(`SELECT id, rating, body, name, reply, created_at FROM shopkit_reviews
    WHERE product_id = ? AND hidden_at IS NULL AND deleted_at IS NULL AND id < ? ORDER BY id DESC LIMIT ?`, productId, before ?? Number.MAX_SAFE_INTEGER, limit + 1).toArray()
  const items = rows.slice(0, limit).map(({ created_at, ...row }): PublicReview => ({ ...row, at: created_at }))
  return { items, next: rows.length > limit ? items.at(-1)!.id : null, timeZone: getSetting(sql, 'shopkit.timezone') }
}

/** The product page's part: null without a shown review, or while the feature is off. */
export function latestReviews(sql: SqlStorage, productId: number): { total: ReviewTotal; latest: ReviewPage } | null {
  if (!reviewsOn(sql)) return null
  const row = sql.exec<{ review_count: number; review_sum: number }>('SELECT review_count, review_sum FROM shopkit_products WHERE id = ?', productId).one()
  const total = reviewTotal(row.review_count, row.review_sum)
  return total && { total, latest: shown(sql, productId, REVIEW_LIMITS.latest, null) }
}

/** `/produk/:slug/ulasan`. Null while the feature is off, and for a product the store does not show. */
export function storeReviews(sql: SqlStorage, slug: string, before: number | null): StoreReviews | null {
  if (!reviewsOn(sql)) return null
  const { reviews } = storefrontCacheOf(sql)
  if (before === null && reviews.has(slug)) return reviews.get(slug)!
  const p = sql.exec<{ id: number; name: string; review_count: number; review_sum: number; image: string | null }>(`SELECT id, name, review_count, review_sum,
    (SELECT key FROM shopkit_product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS image FROM shopkit_products p WHERE slug = ? AND visibility != 'hidden'`, slug).toArray()[0]
  const result = p ? { product: { name: p.name, slug, image: p.image }, total: reviewTotal(p.review_count, p.review_sum), ...shown(sql, p.id, REVIEW_LIMITS.page, before) } : null
  if (before === null) setBounded(reviews, slug, result)
  return result
}

const ROWS = `(SELECT r.id, r.rating, r.body, r.name, r.reply, r.created_at, r.hidden_at IS NOT NULL AS hidden, r.hidden_reason, r.hidden_at, u.username AS hidden_by,
    p.code AS product, p.name AS product_name, o.number
  FROM shopkit_reviews r JOIN shopkit_products p ON p.id = r.product_id JOIN shopkit_orders o ON o.id = r.order_id
  LEFT JOIN users u ON u.id = r.hidden_by WHERE r.deleted_at IS NULL)`
const LIST: ListSpec = {
  search: 'body', sort: { created: 'id' }, defaultSort: '-created',
  facets: { status: { column: 'hidden', values: { shown: 0, hidden: 1 } }, rating: { column: 'rating', values: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 } } },
}
type AdminRow = { id: number; rating: number; body: string; name: string; reply: string; created_at: number; hidden_reason: HideReason | null; hidden_at: number | null; hidden_by: string | null; product: string; product_name: string; number: string }

/** Produk > Ulasan. Null while the feature is off. */
export function listReviews(sql: SqlStorage, search: string): ReviewList | null {
  if (!reviewsOn(sql)) return null
  const params = new URLSearchParams(search), product = params.get('product')
  const { items, total } = listPage<AdminRow>(sql, ROWS, '*', LIST, parseListQuery(params, LIST), product ? { where: 'product = ?', params: [product] } : undefined)
  return {
    total, items: items.map((r): AdminReview => ({ id: r.id, rating: r.rating, body: r.body, name: r.name, reply: r.reply, at: r.created_at, product: r.product, productName: r.product_name, order: r.number,
      hidden: r.hidden_at === null ? null : { reason: r.hidden_reason!, by: r.hidden_by, at: r.hidden_at } })),
    products: sql.exec<{ code: string; name: string }>('SELECT code, name FROM shopkit_products WHERE id IN (SELECT product_id FROM shopkit_reviews WHERE deleted_at IS NULL) ORDER BY name, id').toArray(),
  }
}

/** Staff hide, show, or reply ('' removes the reply). Null: no such review, or the feature is off. */
export function reviewAction(storage: Storage, actorId: number, id: number, input: ReviewAction): { ok: true } | null {
  const { sql } = storage
  return changed<{ ok: true } | null>(storage, (touch) => {
    const row = reviewsOn(sql) ? sql.exec<Row>('SELECT id, product_id, rating, hidden_at, deleted_at FROM shopkit_reviews WHERE id = ? AND deleted_at IS NULL', id).toArray()[0] : undefined
    if (!row) return null
    const now = Date.now()
    if (input.action === 'reply') sql.exec('UPDATE shopkit_reviews SET reply = ?, replied_at = ? WHERE id = ?', input.reply, input.reply ? now : null, id)
    else if (input.action === 'hide') sql.exec('UPDATE shopkit_reviews SET hidden_reason = ?, hidden_by = ?, hidden_at = ? WHERE id = ?', input.reason, actorId, now, id)
    else sql.exec('UPDATE shopkit_reviews SET hidden_reason = NULL, hidden_by = NULL, hidden_at = NULL WHERE id = ?', id)
    if (input.action !== 'reply') tally(sql, row.product_id, shownRating(row), input.action === 'show' ? row.rating : null)
    touch(row.product_id)
    return { ok: true }
  })
}
