import type { AppSettings, Offer } from '../contract'

/** What a public page may know of a visible app, besides its release (Offer). */
export type PublicApp = Pick<AppSettings, 'usecase' | 'page' | 'screenshots' | 'screenshot_key'>

/** Whether Cloudflare's free plan runs the app without a payment method: it stores no files and is small enough. */
export const needsNoCard = ({ r2Buckets, worker }: Pick<Offer, 'r2Buckets' | 'worker'>) => r2Buckets.length === 0 && worker.freePlan

/** `text` on one line, cut at a word when it is longer than `limit`. */
export function brief(text: string | null, limit: number): string | null {
  const line = text?.replace(/\s+/g, ' ').trim()
  if (!line || line.length <= limit) return line || null
  const cut = line.slice(0, limit - 1)
  const word = cut.lastIndexOf(' ')
  return `${(word > limit / 2 ? cut.slice(0, word) : cut).replace(/[\s,.;:]+$/, '')}…`
}
