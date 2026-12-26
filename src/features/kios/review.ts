// Reviews by buyers (SPEC 19): their rules and what each side sees. Pure, browser-safe.
export const REVIEW_LIMITS = { body: 1000, name: 40, reply: 500, latest: 10, page: 20, adminPage: 20, client: 20 }
export const REVIEW_MESSAGES = {
  rating: 'Pilih 1 sampai 5 bintang.',
  body: 'Ulasan maksimal 1.000 karakter.',
  name: 'Nama tampilan maksimal 40 karakter.',
  reply: 'Balasan maksimal 500 karakter.',
  limited: 'Terlalu banyak percobaan. Coba lagi nanti.',
  missing: 'Ulasan tidak ditemukan.',
} as const
/** The name shown when the buyer hides theirs, or left it empty. */
export const HIDDEN_NAME = 'Pembeli'

/** `name`: '' shows "Pembeli". Both texts are plain text. */
export type ReviewInput = { rating: number; body: string; name: string }
/** A review as any visitor may see it: never the email or the order number (TC-40). */
export type PublicReview = ReviewInput & { id: number; reply: string; at: number }
/** One page of a product's reviews; `next`: ask for those before this id, null at the end. */
export type ReviewPage = { items: PublicReview[]; next: number | null }
/** The shown reviews' number and sum of stars. */
export type ReviewTotal = { count: number; sum: number }
export type AdminReview = PublicReview & { productId: number; title: string; email: string; orderNumber: string; hidden: boolean }
export const REVIEW_TABS = { all: 'Semua', shown: 'Tampil', hidden: 'Disembunyikan' } as const
export type ReviewTab = keyof typeof REVIEW_TABS
export type ReviewFilter = { tab: ReviewTab; product: number | null; rating: number | null; page: number }
export type ReviewList = { items: AdminReview[]; total: number; products: { id: number; title: string }[] }

/** `4,7`: the average with one decimal. */
export const averageText = (t: ReviewTotal) => (t.sum / t.count).toFixed(1).replace('.', ',')

type Read<T> = { ok: true; value: T } | { ok: false; error: string }
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '')

export function readReview(raw: Record<string, unknown> | null): Read<ReviewInput> {
  const fail = (error: string) => ({ ok: false, error }) as const
  const rating = Number(raw?.rating), body = text(raw?.body), name = raw?.hideName === true ? '' : text(raw?.name).replace(/\s+/g, ' ')
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(REVIEW_MESSAGES.rating)
  if (body.length > REVIEW_LIMITS.body) return fail(REVIEW_MESSAGES.body)
  if (name.length > REVIEW_LIMITS.name) return fail(REVIEW_MESSAGES.name)
  return { ok: true, value: { rating, body, name } }
}

/** What the creator may change: hidden or shown, and the reply ('' removes it). Never the stars or the text (TC-41). */
export function readReviewChange(raw: Record<string, unknown> | null): Read<{ hidden?: boolean; reply?: string }> {
  const reply = raw?.reply === undefined ? undefined : text(raw.reply)
  if (reply !== undefined && reply.length > REVIEW_LIMITS.reply) return { ok: false, error: REVIEW_MESSAGES.reply }
  return { ok: true, value: { hidden: typeof raw?.hidden === 'boolean' ? raw.hidden : undefined, reply } }
}

const positive = (v: string | null) => (v && /^[1-9]\d{0,9}$/.test(v) ? Number(v) : null)
export function readReviewFilter(params: URLSearchParams): ReviewFilter {
  const tab = params.get('tab') ?? 'all', rating = positive(params.get('rating'))
  return { tab: Object.hasOwn(REVIEW_TABS, tab) ? tab as ReviewTab : 'all', product: positive(params.get('product')), rating: rating && rating <= 5 ? rating : null, page: positive(params.get('page')) ?? 1 }
}
