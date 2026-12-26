// Meta Pixel and GA4 (SPEC 20): the ids' shape, the mode, and a visitor's choice. Pure and browser-safe: the settings,
// the pages, and the browser scripts share it.
export const META_ID = /^\d{6,20}$/, GOOGLE_ID = /^G-[A-Z0-9]{4,16}$/
export const TRACKING_MODES = { ask: 'Tanya pengunjung dulu', direct: 'Langsung' } as const
export type TrackingMode = keyof typeof TRACKING_MODES

/** The store's tracking, the same for every visitor; null when no id is set: nothing is loaded and nothing is asked. */
export type Tracking = { meta: string; google: string; mode: TrackingMode }

export type TrackedItem = { code: string; title: string; quantity: number; price: number }
/** What the page tells the tags besides the visit. Never anything about the buyer. */
export type TrackedView = { event: 'product' | 'checkout'; item: TrackedItem }
/** A paid order as the order page hands it to `/terima-kasih`: no number, no secret, no buyer. */
export type TrackedPurchase = { id: string; total: number; items: TrackedItem[]; message: string }

/** Where the choice lives: this browser only, for 180 days. */
export const CHOICE_KEY = 'kios-pelacakan', PURCHASE_KEY = 'kios-pembelian', COUNTED_KEY = 'kios-terhitung'
const CHOICE_LIFE = 180 * 86_400_000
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

/** An id for a purchase, the same on every device and not reversible to the order. */
export async function purchaseId(secret: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kios-purchase:${secret}`))
  return [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')
}
