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
