// The storefront's data (SPEC 4), read once per page and cached (cache.ts). Runs only inside the Durable Object.
import { cached } from './cache'
import type { Storefront } from './contract'
import { getProfile } from './server'
import { toBlock } from './pages'

/** A visible page by slug (null for the home page) with its visible blocks; `page` is null for a missing or hidden one. */
export function storefront(sql: SqlStorage, slug: string | null): Storefront {
  return cached(sql, slug ?? '', () => {
    const pages = sql.exec<{ id: number; slug: string; title: string; home: number }>(
      'SELECT id, slug, title, home FROM kios_pages WHERE visible = 1 ORDER BY position, id').toArray()
    const page = pages.find((p) => (slug === null ? p.home === 1 : p.slug === slug))
    const tabs = pages.map((p) => ({ slug: p.slug, title: p.title, home: p.home === 1 }))
    if (!page) return { profile: getProfile(sql), pages: tabs, page: null, blocks: [] }
    const blocks = sql.exec<Parameters<typeof toBlock>[0]>(
      `SELECT id, page_id, type, position, visible, highlight, wiggle, show_from, show_until, data, product_id
       FROM kios_blocks WHERE page_id = ? AND visible = 1 ORDER BY position, id`, page.id).toArray()
      .map(toBlock).map(({ pageId: _p, position: _o, visible: _v, ...block }) => block)
    return {
      profile: getProfile(sql),
      pages: tabs,
      page: { slug: page.slug, title: page.title, home: page.home === 1 },
      blocks,
    }
  })
}
