// The storefront's data (SPEC 4), read once per page and cached (cache.ts). Runs only inside the Durable Object.
import { cached } from './cache'
import type { ProductView, Storefront } from './contract'
import { cardsOf, productPage } from './products'
import { REVIEW_LIMITS } from './review'
import { shownReviews } from './reviews'
import { getProfile } from './server'
import { shopState } from './payments'
import { toBlock } from './pages'
import { getSetting } from '@/features/settings/server'
import { trackingOf } from './trackings'
import { shownVouchers } from './vouchers'

/** A visible page by slug (null for the home page) with its visible blocks; `page` is null for a missing or hidden one. */
export function storefront(sql: SqlStorage, slug: string | null): Storefront {
  return cached(sql, slug ?? '', () => {
    const pages = sql.exec<{ id: number; slug: string; title: string; home: number }>(
      'SELECT id, slug, title, home FROM kios_pages WHERE visible = 1 ORDER BY position, id').toArray()
    const page = pages.find((p) => (slug === null ? p.home === 1 : p.slug === slug))
    const tabs = pages.map((p) => ({ slug: p.slug, title: p.title, home: p.home === 1 }))
    if (!page) return { profile: getProfile(sql), pages: tabs, page: null, blocks: [], products: {}, tracking: null }
    const blocks = sql.exec<Parameters<typeof toBlock>[0]>(
      `SELECT id, page_id, type, position, visible, highlight, wiggle, show_from, show_until, data, product_id
       FROM kios_blocks WHERE page_id = ? AND visible = 1 ORDER BY position, id`, page.id).toArray()
      .map(toBlock).map(({ pageId: _p, position: _o, visible: _v, ...block }) => block)
    return {
      profile: getProfile(sql),
      pages: tabs,
      page: { id: page.id, slug: page.slug, title: page.title, home: page.home === 1 },
      blocks,
      products: Object.fromEntries(cardsOf(sql, blocks.flatMap((b) => (b.productId === null ? [] : [b.productId])))),
      tracking: trackingOf(sql),
    }
  })
}

/** A page of a product's reviews. Only the first is cached: the others take any id, and would push the storefront out. */
export const reviewPage = (sql: SqlStorage, productId: number, before: number | null) => {
  const load = () => shownReviews(sql, productId, REVIEW_LIMITS.page, before)
  return before === null ? cached(sql, `r:${productId}`, load) : load()
}

/** A product page's data, cached like the storefront's. */
export const productView = (sql: SqlStorage, code: string): ProductView =>
  cached(sql, `p:${code}`, () => {
    const product = productPage(sql, code)
    return { profile: getProfile(sql), product, shop: shopState(sql), vouchers: product ? shownVouchers(sql, product.id) : [], zone: getSetting(sql, 'kios.timezone'), tracking: trackingOf(sql) }
  })
