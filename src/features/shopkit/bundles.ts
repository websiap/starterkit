// Bundle (Durable Object only): staff's bundles, the storefront's bundle page, and the rules cart pricing reads.
import { BUNDLE_LIMITS, type Bundle, type BundleInput, type BundleOptional, type BundlePriceType, type BundleRule, type BundleSummary, type StoreBundle, type StoreBundleCard } from './bundle'
import type { FieldErrors } from './contract'
import { getProduct, unusedMedia } from './products'
import { storeBuyable } from './storefront'
import { forSale } from './preorder'
import { storefrontCacheOf } from './cache'

const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function newCode(sql: SqlStorage): string {
  for (;;) {
    const code = 'B-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!sql.exec('SELECT 1 FROM shopkit_bundles WHERE code = ?', code).toArray().length) return code
  }
}

type Row = { id: number; code: string; name: string; slug: string; description: string; image: string | null; visibility: 'public' | 'hidden'
  price_type: BundlePriceType; price_value: number; created_at: number; updated_at: number }
type GroupRow = { position: number; name: string; optional: BundleOptional }

function groupsOf(sql: SqlStorage, bundleId: number) {
  const groups = sql.exec<GroupRow>('SELECT position, name, optional FROM shopkit_bundle_groups WHERE bundle_id = ? ORDER BY position', bundleId).toArray()
  const options = sql.exec<{ group_position: number; id: number; code: string; name: string }>(`SELECT o.group_position, p.id, p.code, p.name FROM shopkit_bundle_options o
    JOIN shopkit_products p ON p.id = o.product_id WHERE o.bundle_id = ? AND p.archived_at IS NULL ORDER BY o.group_position, o.position`, bundleId).toArray()
  return groups.map((g) => ({ name: g.name, optional: g.optional, products: options.filter((o) => o.group_position === g.position).map((o) => ({ id: o.id, code: o.code, name: o.name })) }))
}

const view = (sql: SqlStorage, r: Row): Bundle => ({
  id: r.id, code: r.code, name: r.name, slug: r.slug, description: r.description, image: r.image, visibility: r.visibility,
  priceType: r.price_type, priceValue: r.price_value, createdAt: r.created_at, updatedAt: r.updated_at, groups: groupsOf(sql, r.id),
})

export function listBundles(sql: SqlStorage): BundleSummary[] {
  return sql.exec<BundleSummary>(`SELECT code, name, slug, visibility, image, price_type AS priceType, price_value AS priceValue,
    (SELECT count(*) FROM shopkit_bundle_groups g WHERE g.bundle_id = b.id) AS groups FROM shopkit_bundles b ORDER BY b.created_at DESC, b.id DESC`).toArray()
}

export function getBundle(sql: SqlStorage, code: string): Bundle | null {
  const row = sql.exec<Row>('SELECT * FROM shopkit_bundles WHERE code = ?', code).toArray()[0]
  return row ? view(sql, row) : null
}

/** Adds (`code` null) or saves a bundle. Null for an unknown code. `unusedImages` are images nothing uses any more. */
export function saveBundle(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, input: BundleInput, code: string | null):
  { bundle: Bundle; unusedImages: string[] } | FieldErrors | null {
  const { sql } = storage
  type Result = { bundle: Bundle; unusedImages: string[] } | FieldErrors | null
  return storage.transactionSync((): Result => {
    const old = code === null ? undefined : sql.exec<{ id: number; image: string | null }>('SELECT id, image FROM shopkit_bundles WHERE code = ?', code).toArray()[0]
    if (code !== null && !old) return null
    if (sql.exec('SELECT 1 FROM shopkit_bundles WHERE slug = ? AND id IS NOT ?', input.slug, old?.id ?? null).toArray().length) return { errors: { slug: 'Slug sudah dipakai bundle lain.' } }
    const ids = new Map<string, number>()
    for (const c of new Set(input.groups.flatMap((g) => g.products))) {
      const p = sql.exec<{ id: number }>('SELECT id FROM shopkit_products WHERE code = ? AND archived_at IS NULL', c).toArray()[0]
      if (!p) return { errors: { groups: 'Ada produk yang tidak ditemukan.' } }
      ids.set(c, p.id)
    }
    const now = Date.now()
    const id = old
      ? (sql.exec(`UPDATE shopkit_bundles SET name = ?, slug = ?, description = ?, image = ?, visibility = ?, price_type = ?, price_value = ?, updated_at = ? WHERE id = ?`,
        input.name, input.slug, input.description, input.image, input.visibility, input.priceType, input.priceValue, now, old.id), old.id)
      : sql.exec<{ id: number }>(`INSERT INTO shopkit_bundles (code, name, slug, description, image, visibility, price_type, price_value, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, newCode(sql), input.name, input.slug, input.description, input.image, input.visibility,
      input.priceType, input.priceValue, now, now).one().id
    sql.exec('DELETE FROM shopkit_bundle_options WHERE bundle_id = ?', id)
    sql.exec('DELETE FROM shopkit_bundle_groups WHERE bundle_id = ?', id)
    input.groups.forEach((g, position) => {
      sql.exec('INSERT INTO shopkit_bundle_groups (bundle_id, position, name, optional) VALUES (?, ?, ?, ?)', id, position, g.name, g.optional)
      g.products.forEach((c, i) => sql.exec('INSERT INTO shopkit_bundle_options (bundle_id, group_position, position, product_id) VALUES (?, ?, ?, ?)', id, position, i, ids.get(c)!))
    })
    const dropped = old?.image && old.image !== input.image ? [old.image] : []
    return { bundle: view(sql, sql.exec<Row>('SELECT * FROM shopkit_bundles WHERE id = ?', id).one()), unusedImages: unusedMedia(sql, dropped) }
  })
}

export function deleteBundle(sql: SqlStorage, code: string): { unusedImages: string[] } | null {
  const row = sql.exec<{ image: string | null }>('DELETE FROM shopkit_bundles WHERE code = ? RETURNING image', code).toArray()[0]
  if (!row) return null
  return { unusedImages: unusedMedia(sql, row.image ? [row.image] : []) }
}

/** A bundle as cart pricing sees it; null when it does not exist or is not sold. */
export function bundleRule(sql: SqlStorage, code: string): BundleRule | null {
  const row = sql.exec<Row>(`SELECT * FROM shopkit_bundles WHERE code = ? AND visibility = 'public'`, code).toArray()[0]
  if (!row) return null
  return { code: row.code, name: row.name, priceType: row.price_type, priceValue: row.price_value,
    groups: groupsOf(sql, row.id).map((g) => ({ optional: g.optional, codes: g.products.map((p) => p.code) })) }
}

/** The bundle page: each group's products a buyer can choose (not hidden or archived), with what the picker needs. */
export function storeBundle(sql: SqlStorage, slug: string, resellerGroup: number | null = null): StoreBundle | null {
  const row = sql.exec<Row>(`SELECT * FROM shopkit_bundles WHERE slug = ? AND visibility = 'public'`, slug).toArray()[0]
  if (!row) return null
  const sale = forSale(sql)
  const groups = groupsOf(sql, row.id).map((g) => ({ name: g.name, optional: g.optional,
    products: g.products.flatMap((p) => { const full = sale(getProduct(sql, p.code)); return full && full.visibility !== 'hidden' ? [storeBuyable(full, resellerGroup)] : [] }) }))
  return { code: row.code, slug: row.slug, name: row.name, description: row.description, image: row.image, priceType: row.price_type, priceValue: row.price_value, groups }
}

/** Public bundles for the storefront's Paket list. */
export function storeBundles(sql: SqlStorage): StoreBundleCard[] {
  const cache = storefrontCacheOf(sql)
  if (cache.bundles) return cache.bundles
  const rows = sql.exec<StoreBundleCard>(`SELECT slug, name, image, price_type AS priceType,
    price_value AS priceValue FROM shopkit_bundles WHERE visibility = 'public' ORDER BY created_at DESC, id DESC LIMIT ?`, BUNDLE_LIMITS.groups * 10).toArray()
  cache.bundles = rows
  return rows
}
