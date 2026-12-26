// Pelacakan (Facebook Pixel, Tiktok Pixel, Google Analytics): the ids' shape, the mode, and a visitor's choice. Pure and
// browser-safe: the settings, the pages, and the browser script (site/tracking.ts) share it.
// (The couriers' "Lacak" links are tracking-link.ts.)
export const META_ID = /^\d{6,20}$/, TIKTOK_ID = /^[A-Z0-9]{10,32}$/, GOOGLE_ID = /^G-[A-Z0-9]{4,16}$/
export const TRACKING_MODES = { ask: 'Tanya pengunjung dulu', direct: 'Langsung' } as const
export type TrackingMode = keyof typeof TRACKING_MODES

/** The store's ids, the same for every visitor. */
export type Tracking = { meta: string; tiktok: string; google: string; mode: TrackingMode }
/**
 * What a page hands its script. The tags read more than they are told: TikTok's sends the text of every button that is
 * clicked, and all three can read a form. So on Checkout they run `apart`, in an empty frame (TAG_FRAME, whose own script
 * gets `frame`) that holds nothing about the buyer.
 */
export type PageTracking = Tracking & { place?: 'apart' | 'frame' }
export const TAG_FRAME = '/checkout/pelacakan'
/** Each field's setting. None is public: only pages that may run tags carry the ids. */
export const TRACKING_KEYS = { meta: 'shopkit.metaPixelId', tiktok: 'shopkit.tiktokPixelId', google: 'shopkit.googleId', mode: 'shopkit.trackingMode' } as const
export const TRACKING_NAMES = { meta: 'Facebook Pixel', tiktok: 'Tiktok Pixel', google: 'Google Analytics' } as const
/** The services in use, by name: "Facebook Pixel dan Google Analytics". */
export function trackingNames(tracking: Tracking): string {
  const names = (Object.keys(TRACKING_NAMES) as (keyof typeof TRACKING_NAMES)[]).filter((key) => tracking[key]).map((key) => TRACKING_NAMES[key])
  return names.length > 2 ? `${names.slice(0, -1).join(', ')}, dan ${names.at(-1)}` : names.join(' dan ')
}

/** Where the choice lives: this browser only, for 180 days. */
export const CHOICE_KEY = 'shopkit.pelacakan'
export const CHOICE_LIFE = 180 * 86_400_000
export type Choice = 'yes' | 'no'
export const choiceText = (choice: Choice, now: number) => JSON.stringify({ choice, at: now })
/** The stored choice; null when there is none, or it is older than 180 days. */
export function readChoice(stored: string | null, now: number): Choice | null {
  try {
    const { choice, at } = JSON.parse(stored ?? 'null') as { choice?: unknown; at?: unknown }
    return (choice === 'yes' || choice === 'no') && typeof at === 'number' && now - at < CHOICE_LIFE ? choice : null
  } catch { return null }
}
/** A refusal always holds; without a choice the mode decides. */
export const mayTrack = (choice: Choice | null, mode: TrackingMode) => choice === 'yes' || (choice === null && mode === 'direct')

/** An item's id at the services: `P-7gFhC`, or `P-7gFhC-2-5` for a combination (its option ids). The product feed uses the same. */
export const itemId = (code: string, combo: readonly number[]) => [code, ...combo].join('-')
export type TrackedItem = { id: string; name: string; quantity: number; price: number }
/** `group`: the item stands for every combination of a product, before one is chosen. */
type Goods = { value: number; items: TrackedItem[]; group?: boolean }
/** What the store tells the tags besides the visit. Never anything about the buyer. */
export type TrackedEvent = { event: 'search'; search: string } | ({ event: 'view' | 'cart' | 'checkout' | 'payment' } & Goods) | ({ event: 'purchase'; id: string } & Goods)
/** An order as the server counts it, once: `id` is random, so it leads to no order. */
export type TrackedPurchase = { id: string; value: number; items: TrackedItem[] }

/** The moment's name at each service (SPEC, "Events"). TikTok's: its help article "Standard Events and Parameters". */
export const EVENT_NAMES: Record<TrackedEvent['event'], { meta: string; tiktok: string; google: string }> = {
  view: { meta: 'ViewContent', tiktok: 'ViewContent', google: 'view_item' },
  search: { meta: 'Search', tiktok: 'Search', google: 'search' },
  cart: { meta: 'AddToCart', tiktok: 'AddToCart', google: 'add_to_cart' },
  checkout: { meta: 'InitiateCheckout', tiktok: 'InitiateCheckout', google: 'begin_checkout' },
  payment: { meta: 'AddPaymentInfo', tiktok: 'AddPaymentInfo', google: 'add_payment_info' },
  purchase: { meta: 'Purchase', tiktok: 'Purchase', google: 'purchase' },
}

/** The invoice page leaves a counted order here for `/terima-kasih`: no address holds it. */
export const PURCHASE_KEY = 'shopkit.pembelian'
export const THANKS = '/terima-kasih'
/** An order is counted within this time of being made. */
export const PURCHASE_AGE = 30 * 86_400_000
/**
 * Whether an order counts as a purchase now: the buyer reported the transfer, or it is paid, or Bayar di Tempat; and it
 * was not counted. `tracked_at`: null until then; 0 for an order that never counts (from staff, or before this feature).
 */
export const countsNow = (order: { payment_status: string; total: number | null; created_at: number; tracked_at: number | null }, now: number) =>
  ['confirmable', 'paid', 'cod'].includes(order.payment_status) && order.total !== null && order.tracked_at === null && now - order.created_at < PURCHASE_AGE
