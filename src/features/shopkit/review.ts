// Rating & Review (pure, browser-safe; from `usecase/kioslink`): the rules of a review, when an order may write one, and
// what each side sees. SPEC, "Rating & Review".
import type { FieldErrors } from './contract'
import type { PaymentStatus, ShippingStatus } from './order'

export const REVIEW_LIMITS = { body: 1000, name: 40, reply: 500, latest: 5, page: 20, client: 20 }
/** The name shown when the buyer hides theirs, or left it empty. */
export const HIDDEN_NAME = 'Pembeli'
/** Why staff may hide a review. A low rating is not a reason. */
export const HIDE_REASONS = { rude: 'Kata kasar', private: 'Data pribadi', spam: 'Spam atau promosi', offtopic: 'Bukan tentang produk' } as const
export type HideReason = keyof typeof HIDE_REASONS
export const REVIEW_CLOSED = 'Pesanan ini belum bisa diulas.'
/** Many stores never press Tandai Sampai: goods that were sent count as arrived after this. */
export const SHIPPED_WAIT = 3 * 86_400_000

/** `name`: '' shows "Pembeli". Both texts are plain text. */
export type ReviewInput = { rating: number; body: string; name: string }
/** A review as any visitor may see it: nothing about the order or the buyer besides the name they chose. */
export type PublicReview = ReviewInput & { id: number; reply: string; at: number }
/** The shown reviews' number and sum of stars. */
export type ReviewTotal = { count: number; sum: number }
export const reviewTotal = (count: number, sum: number): ReviewTotal | null => (count > 0 ? { count, sum } : null)
/** One page of a product's shown reviews; `next`: the page of those before this id, null at the end. */
export type ReviewPage = { items: PublicReview[]; next: number | null; timeZone: string }
export type StoreReviews = ReviewPage & { product: { name: string; slug: string; image: string | null }; total: ReviewTotal | null }
/** One product of an order on its invoice page: the buyer's review, or null when they may write one. */
export type OrderReview = { code: string; name: string; image: string | null; review: (ReviewInput & { hidden: boolean; reply: string }) | null }
export type AdminReview = {
  id: number; rating: number; body: string; name: string; reply: string; at: number
  product: string; productName: string; order: string
  /** Null while it shows. */
  hidden: { reason: HideReason; by: string | null; at: number } | null
}
export type ReviewList = { items: AdminReview[]; total: number; products: { code: string; name: string }[] }
export type ReviewAction = { action: 'hide'; reason: HideReason } | { action: 'show' } | { action: 'reply'; reply: string }

/** `4,7`: the average with one decimal. */
export const averageText = (total: ReviewTotal) => (total.sum / total.count).toFixed(1).replace('.', ',')

/** From when an order's products may be reviewed (0: already). Null: not while the order is as it is. */
export function reviewOpensAt(order: { payment: PaymentStatus; shipping: ShippingStatus; lastShipment: number | null }): number | null {
  // A refused refund leaves the buyer with the goods, and the store with the money: as if paid.
  const paid = order.payment === 'paid' || order.payment === 'refund_rejected'
  if (order.shipping === 'delivered') return paid || order.payment === 'cod' ? 0 : null
  if (!paid) return null
  if (order.shipping === 'none') return 0
  return order.shipping === 'shipped' && order.lastShipment !== null ? order.lastShipment + SHIPPED_WAIT : null
}

const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '')

export function parseReview(value: unknown): { value: ReviewInput } | FieldErrors {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const errors: Record<string, string> = {}
  const body = text(v.body), name = v.hideName === true ? '' : text(v.name).replace(/\s+/g, ' ')
  if (!Number.isInteger(v.rating) || (v.rating as number) < 1 || (v.rating as number) > 5) errors.rating = 'Pilih 1 sampai 5 bintang.'
  if (body.length > REVIEW_LIMITS.body) errors.body = 'Ulasan maksimal 1.000 karakter.'
  if (name.length > REVIEW_LIMITS.name) errors.name = 'Nama tampilan maksimal 40 karakter.'
  return Object.keys(errors).length ? { errors } : { value: { rating: v.rating as number, body, name } }
}

/** What staff may do with a review: never its stars or its text. Null: not a known action. */
export function parseReviewAction(value: unknown): { value: ReviewAction } | FieldErrors | null {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  switch (v.action) {
    case 'hide': return typeof v.reason === 'string' && Object.hasOwn(HIDE_REASONS, v.reason)
      ? { value: { action: 'hide', reason: v.reason as HideReason } } : { errors: { reason: 'Pilih alasan menyembunyikan.' } }
    case 'show': return { value: { action: 'show' } }
    case 'reply': {
      if (typeof v.reply !== 'string') return null
      const reply = text(v.reply)
      return reply.length > REVIEW_LIMITS.reply ? { errors: { reply: 'Balasan maksimal 500 karakter.' } } : { value: { action: 'reply', reply } }
    }
    default: return null
  }
}
