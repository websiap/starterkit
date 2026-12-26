// What search engines may list (Durable Object only): the public store and nothing else. Kept in memory for an hour and
// until a write that can change it (cache.ts); an order is not one, so a product that just sold out stays until then.
import { discoveryCacheOf } from './cache'
import { listable, storeCatalogs } from './storefront'

/** `at`: the last change (UTC milliseconds), when the page has one. */
export type SitemapEntry = { path: string; at: number | null }
export const SITEMAP_TTL = 3_600_000
/** The most a sitemap file may hold. */
const MAX = 50_000

export function sitemapEntries(sql: SqlStorage, now = Date.now()): SitemapEntry[] {
  const cache = discoveryCacheOf(sql)
  if (cache.sitemap && now - cache.sitemap.at < SITEMAP_TTL) return cache.sitemap.entries
  const rows = (prefix: string, query: string) => sql.exec<{ slug: string; at: number | null }>(query).toArray().map(({ slug, at }): SitemapEntry => ({ path: `${prefix}/${slug}`, at }))
  const bundles = rows('/paket', "SELECT slug, updated_at AS at FROM shopkit_bundles WHERE visibility = 'public' ORDER BY id")
  const plain = (path: string): SitemapEntry => ({ path, at: null })
  const entries = [
    plain('/'), plain('/produk'), ...(bundles.length ? [plain('/paket')] : []),
    ...rows('/kategori', `SELECT c.slug, NULL AS at FROM shopkit_categories c WHERE EXISTS (SELECT 1 FROM shopkit_products p WHERE p.category_id = c.id AND ${listable(sql)}) ORDER BY c.position, c.name`),
    ...storeCatalogs(sql).map((slug) => plain(`/katalog/${slug}`)),
    ...rows('/produk', `SELECT p.slug, p.updated_at AS at FROM shopkit_products p WHERE ${listable(sql)} AND p.seo_hidden = 0 AND p.archived_at IS NULL ORDER BY p.id`),
    ...bundles,
    ...rows('/halaman', "SELECT slug, updated_at AS at FROM shopkit_pages WHERE visibility = 'public' ORDER BY position, id"),
  ].slice(0, MAX)
  cache.sitemap = { at: now, entries }
  return entries
}
