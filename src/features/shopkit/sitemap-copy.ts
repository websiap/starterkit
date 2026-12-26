// The Worker's own copy of the sitemap, so a crawler's repeated visits skip the Durable Object (the approach of
// `usecase/kioslink`'s public-cache.ts). Paths only: the origin comes from each request.
import type { SitemapEntry } from './sitemap'

const TTL = 3_600_000
let copy: { at: number; entries: SitemapEntry[] } | null = null

export async function sitemapCopy(load: () => Promise<SitemapEntry[]>): Promise<SitemapEntry[]> {
  if (!copy || Date.now() - copy.at >= TTL) copy = { at: Date.now(), entries: await load() }
  return copy.entries
}
/** For tests, where one isolate serves many databases. */
export const forgetSitemap = () => { copy = null }
