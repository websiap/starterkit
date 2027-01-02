// What the sitemap and the feed list (SPEC §7.3): published content that search engines may see, and nothing else.
// Read in the Durable Object and kept there until the next write.
import type { EntryData, Seo } from '@/features/cms/entries/contract'
import { PublicData, listBindings } from '@/features/cms/templates/server'
import { publicSettings } from '@/features/settings/read'
import { activeDefinition } from '@/features/cms/content-types/server'
import { firstText } from './describe'
import { publicData } from '@/features/cms/content-types/contract'
import { storedHome } from './server'

export const LISTING_LIMITS = { sitemap: 50_000, feed: 20 } as const
export type SitemapUrl = { path: string; updatedAt: string | null }
export type FeedItem = { path: string; title: string; description: string; publishedAt: string }

/** A value kept while the public settings object is: the Durable Object drops that after every write. */
function kept<T>(read: (sql: SqlStorage) => T) {
  const cache = new WeakMap<object, T>()
  return (sql: SqlStorage): T => {
    const key = publicSettings(sql)
    let found = cache.get(key)
    if (found === undefined) cache.set(key, found = read(sql))
    return found
  }
}

type Listed = { id: number; type_id: string; slug: string; parent: number | null; updated: string | null; hidden: number }

export const sitemap = kept((sql): SitemapUrl[] => {
  const bindings = listBindings(sql)
  const home = storedHome(sql)
  const urls: SitemapUrl[] = [{ path: '/', updatedAt: null }]
  for (const binding of bindings) {
    const fixed = binding.view === 'list' && binding.pattern !== '/'
    if (fixed && !(home?.kind === 'list' && home.type === binding.type)) urls.push({ path: binding.pattern, updatedAt: null })
  }
  // One pass over the published entries: the chain of a page is followed in memory.
  const entries = new Map(sql.exec<Listed>(
    `SELECT e.id, e.type_id, e.published_slug AS slug, e.published_parent_id AS parent, e.published_at AS updated,
       coalesce(json_extract(r.seo, '$.hidden'), 0) AS hidden
     FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.published_revision
     WHERE e.published_revision IS NOT NULL ORDER BY e.id`,
  ).toArray().map(entry => [entry.id, entry]))
  const patterns = new Map(bindings.filter(b => b.view === 'detail').map(b => [b.type, b.pattern]))
  const chain = (entry: Listed): string | null => {
    const slugs = [entry.slug]
    const seen = new Set([entry.id])
    for (let parent = entry.parent; parent !== null;) {
      const above = entries.get(parent)
      if (!above || seen.has(above.id)) return null
      slugs.unshift(above.slug); seen.add(above.id); parent = above.parent
    }
    return slugs.join('/')
  }
  for (const entry of entries.values()) {
    const pattern = patterns.get(entry.type_id)
    if (!pattern || entry.hidden || (home?.kind === 'page' && home.id === entry.id)) continue
    const path = pattern.endsWith('*path') ? chain(entry) : entry.slug
    if (path !== null) urls.push({ path: pattern.replace(/\*path|:slug/, path), updatedAt: entry.updated })
    if (urls.length >= LISTING_LIMITS.sitemap) break
  }
  return urls
})

/** The newest published articles. */
export const feed = kept((sql): FeedItem[] => {
  const active = activeDefinition(sql, 'artikel')
  if (!active) return []
  const data = new PublicData(sql, 'published')
  return sql.exec<{ id: number; type_id: string; slug: string; parent_id: number | null; data: string; seo: string | null; first_published_at: string; updated_at: string }>(
    `SELECT e.id, e.type_id, e.published_slug AS slug, e.published_parent_id AS parent_id, r.data, r.seo, e.first_published_at, e.updated_at
     FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.published_revision
     WHERE e.type_id = 'artikel' AND e.published_revision IS NOT NULL AND coalesce(json_extract(r.seo, '$.hidden'), 0) = 0
     ORDER BY e.first_published_at DESC, e.id DESC LIMIT ?`, LISTING_LIMITS.feed,
  ).toArray().flatMap(row => {
    const path = data.url(row)
    if (path === null) return []
    const entry = publicData(active.definition, JSON.parse(row.data) as EntryData)
    const description = (row.seo ? (JSON.parse(row.seo) as Seo).description : undefined) ?? firstText(active.definition, entry) ?? ''
    return [{ path, title: data.title(row), description, publishedAt: row.first_published_at }]
  })
})
