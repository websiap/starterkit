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

const sentencesOf = (text: string | null) => text?.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“(])/u).filter(Boolean) ?? []

/** One line for a card: the summary, else the first sentence of the description. */
export const oneLine = (page: PublicApp['page'], description: string | null, limit = 110) => page.summary ?? brief(sentencesOf(description)[0] ?? null, limit)

/** An app page's opening sentence, and the paragraphs of the description it leaves for further down, so nothing is said twice. */
export function introOf(tagline: string | null, description: string | null): { lede: string | null; about: string[] } {
  const sentences = sentencesOf(description)
  const first = sentences[0] ?? null
  const lede = tagline ?? brief(first, 160)
  const rest = lede !== null && lede === first ? sentences.slice(1) : sentences
  return { lede, about: Array.from({ length: Math.ceil(rest.length / 2) }, (_, index) => rest.slice(index * 2, index * 2 + 2).join(' ')) }
}
