// Product & service catalog CRUD and search (runs inside Durable Object `Db`).
import type { CatalogItem, CatalogItemInput } from './contract'

type RawCatalogRow = {
  id: string
  sku: string | null
  name: string
  description: string
  price: number
  currency: string
  active: number
  updated_at: number
}

function toCatalogItem(r: RawCatalogRow): CatalogItem {
  return { ...r, active: r.active === 1 }
}

export function listCatalog(sql: SqlStorage, activeOnly = false): CatalogItem[] {
  const query = activeOnly
    ? 'SELECT id, sku, name, description, price, currency, active, updated_at FROM sb_catalog WHERE active = 1 ORDER BY name'
    : 'SELECT id, sku, name, description, price, currency, active, updated_at FROM sb_catalog ORDER BY active DESC, name'
  return sql.exec<RawCatalogRow>(query).toArray().map(toCatalogItem)
}

export function getCatalogItem(sql: SqlStorage, id: string): CatalogItem | null {
  const row = sql
    .exec<RawCatalogRow>('SELECT id, sku, name, description, price, currency, active, updated_at FROM sb_catalog WHERE id = ?', id)
    .toArray()[0]
  return row ? toCatalogItem(row) : null
}

export function upsertCatalogItem(sql: SqlStorage, input: CatalogItemInput): CatalogItem {
  const id = input.id || crypto.randomUUID()
  const now = Date.now()
  sql.exec(
    `INSERT INTO sb_catalog (id, sku, name, description, price, currency, active, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       sku = excluded.sku,
       name = excluded.name,
       description = excluded.description,
       price = excluded.price,
       currency = excluded.currency,
       active = excluded.active,
       updated_at = excluded.updated_at`,
    id,
    input.sku ?? null,
    input.name,
    input.description,
    input.price,
    input.currency ?? 'IDR',
    input.active === false ? 0 : 1,
    now,
  )
  return getCatalogItem(sql, id)!
}

export function deleteCatalogItem(sql: SqlStorage, id: string): boolean {
  const exists = sql.exec<{ id: string }>('SELECT id FROM sb_catalog WHERE id = ?', id).toArray()[0]
  if (!exists) return false
  sql.exec('DELETE FROM sb_catalog WHERE id = ?', id)
  return true
}

export function searchCatalog(sql: SqlStorage, query: string, limit = 5): CatalogItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return listCatalog(sql, true).slice(0, limit)
  const pat = `%${q.replace(/[\\%_]/g, ch => `\\${ch}`)}%`
  return sql
    .exec<RawCatalogRow>(
      `SELECT id, sku, name, description, price, currency, active, updated_at
       FROM sb_catalog
       WHERE active = 1
         AND (LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(sku, '')) = ?)
       ORDER BY name
       LIMIT ?`,
      pat,
      pat,
      q,
      limit,
    )
    .toArray()
    .map(toCatalogItem)
}
