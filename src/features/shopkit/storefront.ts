// What the storefront reads: public lists, catalogs, the home sections, and a product page. Runs only inside the
// Durable Object. Lists show `public` products that have a price; `link` products open only from their URL.
import { getSetting } from '@/features/settings/server'
import { catalogProductIds } from './catalogs'
import type { CatalogCondition } from './catalog'
import type { StoreCard, StoreProduct } from './picker'
import { memberRules, priceCart, type CartInputLine, type PricedCart } from './cart-pricing'
import type { Product } from './contract'
import { getProduct, preorderOf, productBySlug } from './products'
import type { SpecRow } from './spec'
import { specOf } from './specs'
import { bundleRule, storeBundles } from './bundles'
import { feedSettings } from './feeds'
import { forSale, preorderOn } from './preorder'
import { reviewTotal, type ReviewPage, type ReviewTotal } from './review'
import { latestReviews, reviewsOn } from './reviews'
import type { StoreBundleCard } from './bundle'
import type { StorePo } from './po'
import { openStorePo } from './po-list'
import { setBounded, storefrontCacheOf } from './cache'

export const STORE_PAGE_SIZE = 24
export type StoreSort = 'terbaru' | 'termurah' | 'termahal'
export type StorePage = { items: StoreCard[]; total: number; page: number; pages: number }
export type StoreList = StorePage & { category: { name: string; slug: string } | null }
export type StoreHome = { categories: { name: string; slug: string; products: number }[]; catalogs: { name: string; slug: string; items: StoreCard[] }[]; newest: StoreCard[]; bundles: StoreBundleCard[]; verification: string; po: Pick<StorePo, 'code' | 'name' | 'closesAt' | 'timeZone'>[] }

const SOLD_OUT = 'p.track_stock = 1 AND p.allow_backorder = 0 AND p.stock_total <= 0'
const CARD = `p.slug, p.name, p.price_min AS priceMin, p.price_max AS priceMax, (${SOLD_OUT}) AS soldOut,
  (SELECT key FROM shopkit_product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS image,
  (SELECT max(r.compare_at) FROM shopkit_price_rules r WHERE r.product_id = p.id AND r.min_qty = 1 AND r.price = p.price_min AND r.compare_at > r.price) AS compareAt,
  p.preorder_days AS preorderDays, p.preorder_date AS preorderDate, p.review_count AS reviewCount, p.review_sum AS reviewSum`
const ORDER: Record<StoreSort, string> = { terbaru: 'p.created_at DESC, p.id DESC', termurah: 'p.price_min, p.id DESC', termahal: 'p.price_max DESC, p.id DESC' }

/** Products a list may show: public, priced, and not sold out when the store hides sold-out products. */
export const listable = (sql: SqlStorage) => `p.visibility = 'public' AND p.price_min IS NOT NULL${getSetting(sql, 'shopkit.outOfStock') === 'hide' ? ` AND NOT (${SOLD_OUT})` : ''}`

type CardRow = Omit<StoreCard, 'soldOut' | 'preorder' | 'rating'> & { soldOut: number; preorderDays: number | null; preorderDate: string | null; reviewCount: number; reviewSum: number }
/** Row to card; the estimate only while the store offers Pre Order, the stars only with Rating & Review. */
const cardOf = (sql: SqlStorage) => {
  const on = preorderOn(sql), stars = reviewsOn(sql)
  return ({ preorderDays, preorderDate, reviewCount, reviewSum, ...row }: CardRow): StoreCard => ({ ...row, soldOut: !!row.soldOut, preorder: on ? preorderOf({ preorder_days: preorderDays, preorder_date: preorderDate }) : null, rating: stars ? reviewTotal(reviewCount, reviewSum) : null })
}
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

/**
 * One page of the product list; null for an unknown category. Kept in memory until the next write, except searches:
 * their words are the visitor's, so they would push the lists everyone opens out of the cache.
 */
export function storeList(sql: SqlStorage, options: { q?: string; category?: string; sort?: StoreSort; page?: number }): StoreList | null {
  if (options.q?.trim()) return readList(sql, options)
  const { lists } = storefrontCacheOf(sql)
  const key = JSON.stringify([options.category ?? null, options.sort ?? 'terbaru', options.page ?? 1])
  const cached = lists.get(key)
  if (cached) return cached
  const result = readList(sql, options)
  if (result) setBounded(lists, key, result)
  return result
}

function readList(sql: SqlStorage, options: { q?: string; category?: string; sort?: StoreSort; page?: number }): StoreList | null {
  const category = options.category ? sql.exec<{ id: number; name: string; slug: string }>('SELECT id, name, slug FROM shopkit_categories WHERE slug = ?', options.category).toArray()[0] : undefined
  if (options.category && !category) return null
  const where = [listable(sql)]
  const params: SqlStorageValue[] = []
  if (category) { where.push('p.category_id = ?'); params.push(category.id) }
  for (const word of (options.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 6)) { where.push("p.name LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(word)}%`) }
  const total = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM shopkit_products p WHERE ${where.join(' AND ')}`, ...params).one().n
  const pages = Math.max(1, Math.ceil(total / STORE_PAGE_SIZE))
  const page = Math.min(Math.max(1, options.page ?? 1), pages)
  const items = sql.exec<CardRow>(`SELECT ${CARD} FROM shopkit_products p WHERE ${where.join(' AND ')} ORDER BY ${ORDER[options.sort ?? 'terbaru']} LIMIT ? OFFSET ?`,
    ...params, STORE_PAGE_SIZE, (page - 1) * STORE_PAGE_SIZE).toArray().map(cardOf(sql))
  return { items, total, page, pages, category: category ? { name: category.name, slug: category.slug } : null }
}

/** Cards for product ids, in that order, leaving out what a list may not show. */
function cards(sql: SqlStorage, ids: number[]): StoreCard[] {
  if (!ids.length) return []
  const rows = sql.exec<CardRow & { id: number }>(`SELECT p.id, ${CARD} FROM shopkit_products p WHERE ${listable(sql)} AND p.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).toArray()
  const card = cardOf(sql)
  const byId = new Map(rows.map(({ id, ...row }) => [id, card(row)]))
  return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
}

type CatalogRow = { id: number; name: string; slug: string; kind: 'manual' | 'auto'; match: 'all' | 'any'; conditions: string }
const catalogIds = (sql: SqlStorage, row: CatalogRow) => catalogProductIds(sql, { id: row.id, kind: row.kind, match: row.match, conditions: JSON.parse(row.conditions) as CatalogCondition[] })

/** Every card of a catalog, kept in memory until the next write: its pages and the home section share them. */
function catalogCards(sql: SqlStorage, row: CatalogRow): StoreCard[] {
  const { catalogs } = storefrontCacheOf(sql)
  const cached = catalogs.get(row.slug)
  if (cached) return cached
  const result = cards(sql, catalogIds(sql, row))
  setBounded(catalogs, row.slug, result)
  return result
}

/** The catalogs a visitor finds something in, by slug. Looks for one product each; the cards are not needed here. */
export const storeCatalogs = (sql: SqlStorage): string[] =>
  sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs ORDER BY created_at, id').toArray().filter((row) =>
    sql.exec(`SELECT 1 FROM shopkit_products p WHERE p.id IN (SELECT value FROM json_each(?)) AND ${listable(sql)} LIMIT 1`, JSON.stringify(catalogIds(sql, row))).toArray().length > 0).map((row) => row.slug)

export function storeCatalog(sql: SqlStorage, slug: string, page = 1): (StorePage & { name: string; slug: string }) | null {
  const row = sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs WHERE slug = ?', slug).toArray()[0]
  if (!row) return null
  const all = catalogCards(sql, row)
  const pages = Math.max(1, Math.ceil(all.length / STORE_PAGE_SIZE))
  const current = Math.min(Math.max(1, page), pages)
  return { name: row.name, slug: row.slug, items: all.slice((current - 1) * STORE_PAGE_SIZE, current * STORE_PAGE_SIZE), total: all.length, page: current, pages }
}

/** The home sections until Tampilan makes them configurable: catalogs, categories, newest products. */
export function storeHome(sql: SqlStorage): StoreHome {
  // By the clock, so not part of what is cached.
  return { ...homeSections(sql), po: openStorePo(sql).map(({ code, name, closesAt, timeZone }) => ({ code, name, closesAt, timeZone })) }
}

function homeSections(sql: SqlStorage): Omit<StoreHome, 'po'> {
  const cache = storefrontCacheOf(sql)
  if (cache.home) return cache.home
  const catalogs = sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs ORDER BY created_at, id').toArray()
    .map((row) => ({ name: row.name, slug: row.slug, items: catalogCards(sql, row).slice(0, 8) })).filter((c) => c.items.length > 0)
  const categories = sql.exec<{ name: string; slug: string; products: number }>(`SELECT c.name, c.slug, count(p.id) AS products FROM shopkit_categories c
    JOIN shopkit_products p ON p.category_id = c.id AND ${listable(sql)} GROUP BY c.id ORDER BY c.position, c.name`).toArray()
  const newest = sql.exec<CardRow>(`SELECT ${CARD} FROM shopkit_products p WHERE ${listable(sql)} ORDER BY ${ORDER.terbaru} LIMIT 8`).toArray().map(cardOf(sql))
  const result: Omit<StoreHome, 'po'> = { catalogs, categories, newest, bundles: storeBundles(sql).slice(0, 4), verification: feedSettings(sql).verification }
  cache.home = result
  return result
}

export type StoreProductPage = {
  product: StoreProduct
  description: string
  spec: { name: string; rows: SpecRow[] } | null
  category: { name: string; slug: string } | null
  seo: { title: string; description: string; noindex: boolean }
  /** The shown reviews' numbers and the newest few; null without one, or while Rating & Review is off. */
  reviews: { total: ReviewTotal; latest: ReviewPage } | null
}

/** What the browser gets of a product to choose and price it: no cost prices or SKUs; a reseller member's group prices. */
export function storeBuyable(p: Product, resellerGroup: number | null): StoreProduct {
  return {
    code: p.code, slug: p.slug, name: p.name, images: p.images, minQty: p.minQty, maxQty: p.maxQty, wholesale: p.wholesale,
    groups: p.groups, trackStock: p.trackStock, allowBackorder: p.allowBackorder,
    priceRules: p.priceRules.map(({ opts, minQty, price, compareAt }) => ({ opts, minQty, price, compareAt })),
    resellerRules: memberRules(p, resellerGroup).map(({ opts, minQty, price }) => ({ opts, minQty, price })),
    stock: p.stockRules.map(({ opts, stock }) => ({ opts, stock })),
    preorder: p.preorder ?? null,
  }
}

/** A public or link-only product, without cost prices or SKUs; a reseller member also gets its group's prices. */
export function storeProduct(sql: SqlStorage, slug: string, resellerGroup: number | null = null): StoreProductPage | null {
  const cache = storefrontCacheOf(sql)
  const key = `${resellerGroup ?? 'anon'}:${slug}`
  if (cache.products.has(key)) return cache.products.get(key)!
  const p = forSale(sql)(productBySlug(sql, slug))
  if (!p || p.visibility === 'hidden') {
    setBounded(cache.products, key, null)
    return null
  }
  const category = p.categoryId === null ? null : sql.exec<{ name: string; slug: string }>('SELECT name, slug FROM shopkit_categories WHERE id = ?', p.categoryId).toArray()[0] ?? null
  const result: StoreProductPage = {
    product: storeBuyable(p, resellerGroup),
    description: p.description,
    spec: specOf(sql, p.specTableId),
    category,
    seo: { title: p.seoTitle || p.name, description: p.seoDescription, noindex: p.visibility === 'link' || p.seoHidden },
    reviews: latestReviews(sql, p.id),
  }
  setBounded(cache.products, key, result)
  return result
}

/** The cart page's prices: every line re-priced from the current rules and stock. */
export function storeCart(sql: SqlStorage, lines: CartInputLine[], resellerGroup: number | null = null): PricedCart {
  const cache = new Map<string, ReturnType<typeof getProduct>>()
  const sale = forSale(sql)
  const find = (code: string) => { if (!cache.has(code)) cache.set(code, sale(getProduct(sql, code))); return cache.get(code)! }
  return priceCart(find, lines, resellerGroup, (code) => bundleRule(sql, code))
}
