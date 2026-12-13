// Katalog on the server. Runs only inside the Durable Object. Conditions are matched in code (catalog.ts) over the
// product list: a store's product count is small, and discounts and the storefront will call the same function.
import { catalogMatches, type Catalog, type CatalogInput, type CatalogKind, type CatalogMatch, type CatalogSummary, type CatalogCondition } from './catalog'
import { slugify, type FieldErrors, type ProductSummary } from './contract'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type CatalogRow = { id: number; name: string; slug: string; kind: CatalogKind; match: CatalogMatch; conditions: string }

const SUMMARY = `p.id, p.code, p.name, p.slug, p.visibility, p.price_min, p.price_max, p.track_stock, p.stock_total, p.updated_at,
  c.name AS category, (SELECT key FROM shopkit_product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS image`

function manualIds(sql: SqlStorage, catalogId: number): number[] {
  return sql.exec<{ product_id: number }>('SELECT product_id FROM shopkit_catalog_products WHERE catalog_id = ? ORDER BY position', catalogId).toArray().map((r) => r.product_id)
}

/** Ids of the products a catalog holds now, in its order (by hand) or newest first (by conditions). */
export function catalogProductIds(sql: SqlStorage, catalog: Pick<CatalogInput, 'kind' | 'match' | 'conditions'> & { id?: number }): number[] {
  if (catalog.kind === 'manual') return catalog.id === undefined ? [] : manualIds(sql, catalog.id)
  return sql.exec<{ id: number; name: string; price_min: number | null; tags: string; category_id: number | null }>(
    'SELECT id, name, price_min, tags, category_id FROM shopkit_products WHERE archived_at IS NULL ORDER BY id DESC').toArray()
    .filter((p) => catalogMatches({ name: p.name, price: p.price_min, tags: JSON.parse(p.tags) as string[], categoryId: p.category_id }, catalog.match, catalog.conditions))
    .map((p) => p.id)
}

/** Product rows for the given ids, in that order. */
function summaries(sql: SqlStorage, ids: number[]): ProductSummary[] {
  if (!ids.length) return []
  const rows = new Map(sql.exec<ProductSummary>(`SELECT ${SUMMARY} FROM shopkit_products p LEFT JOIN shopkit_categories c ON c.id = p.category_id
    WHERE p.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).toArray().map((r) => [r.id, r]))
  return ids.flatMap((id) => (rows.has(id) ? [rows.get(id)!] : []))
}

function toCatalog(sql: SqlStorage, row: CatalogRow): Catalog {
  const conditions = JSON.parse(row.conditions) as CatalogCondition[]
  const productIds = row.kind === 'manual' ? manualIds(sql, row.id) : []
  const products = row.kind === 'manual' ? productIds.length : catalogProductIds(sql, { ...row, conditions }).length
  return { id: row.id, name: row.name, slug: row.slug, kind: row.kind, match: row.match, conditions, productIds, products }
}

export function listCatalogs(sql: SqlStorage): CatalogSummary[] {
  return sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs ORDER BY name COLLATE NOCASE').toArray().map((row) => {
    const { id, name, slug, kind, products } = toCatalog(sql, row)
    return { id, name, slug, kind, products }
  })
}

export function getCatalog(sql: SqlStorage, id: number): (Catalog & { items: ProductSummary[] }) | null {
  const row = sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs WHERE id = ?', id).toArray()[0]
  if (!row) return null
  const catalog = toCatalog(sql, row)
  return { ...catalog, items: summaries(sql, catalogProductIds(sql, catalog)) }
}

/** The products a form's conditions would hold, before it is saved. */
export function previewCatalog(sql: SqlStorage, input: CatalogInput): { items: ProductSummary[] } {
  return { items: summaries(sql, input.kind === 'manual' ? input.productIds : catalogProductIds(sql, input)) }
}

/** Creates (`id` undefined) or replaces a catalog. Null for an unknown id. */
export function saveCatalog(storage: Storage, input: CatalogInput, id?: number): Catalog | FieldErrors | null {
  const { sql } = storage
  if (id !== undefined && !sql.exec('SELECT 1 FROM shopkit_catalogs WHERE id = ?', id).toArray().length) return null
  const taken = (slug: string) => sql.exec('SELECT 1 FROM shopkit_catalogs WHERE slug = ? AND id IS NOT ?', slug, id ?? null).toArray().length > 0
  if (input.slug && taken(input.slug)) return { errors: { slug: 'Slug sudah dipakai katalog lain.' } }
  const known = new Set(summaries(sql, input.productIds).map((p) => p.id))
  if (input.productIds.some((pid) => !known.has(pid))) return { errors: { productIds: 'Ada produk yang tidak ditemukan. Muat ulang halaman.' } }
  let slug = input.slug
  if (!slug) {
    const root = slugify(input.name) || 'katalog'
    for (let n = 1; ; n++) { slug = n === 1 ? root : `${root}-${n}`; if (!taken(slug)) break }
  }
  const saved = storage.transactionSync(() => {
    const catalogId = id === undefined
      ? sql.exec<{ id: number }>('INSERT INTO shopkit_catalogs (name, slug, kind, match, conditions, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
        input.name, slug, input.kind, input.match, JSON.stringify(input.conditions), Date.now()).one().id
      : (sql.exec('UPDATE shopkit_catalogs SET name = ?, slug = ?, kind = ?, match = ?, conditions = ? WHERE id = ?',
        input.name, slug, input.kind, input.match, JSON.stringify(input.conditions), id), id)
    sql.exec('DELETE FROM shopkit_catalog_products WHERE catalog_id = ?', catalogId)
    input.productIds.forEach((pid, position) => sql.exec('INSERT INTO shopkit_catalog_products (catalog_id, product_id, position) VALUES (?, ?, ?)', catalogId, pid, position))
    return catalogId
  })
  return toCatalog(sql, sql.exec<CatalogRow>('SELECT * FROM shopkit_catalogs WHERE id = ?', saved).one())
}

export function deleteCatalog(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM shopkit_catalogs WHERE id = ? RETURNING id', id).toArray().length > 0
}
