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

// --- Bulk Paste Import (Excel / Google Sheets) -------------------------------

export const CATALOG_IMPORT_MAX_ROWS = 500

export interface CatalogImportRow {
  name?: string
  sku?: string
  price?: string
  description?: string
  active?: string
}

export interface CatalogImportIssue {
  row: number
  field?: string
  message: string
}

/** Parses Indonesian or plain numeric price strings (e.g. "Rp 85.000", "85.000", "85000"). */
export function parsePriceCell(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/,00$/, '')
    .replace(/[.\s,]/g, '')
  if (!cleaned) return null
  if (!/^\d+$/.test(cleaned)) return null
  const n = Number(cleaned)
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000_000_000) return null
  return n
}

export function parseActiveCell(raw: string): boolean {
  const v = raw.trim().toLowerCase()
  if (!v) return true
  if (['0', 'false', 'tidak', 'nonaktif', 'no', 'off', 'habis'].includes(v)) return false
  return true
}

function validateImportRows(records: CatalogImportRow[]): {
  parsed: CatalogItemInput[]
  issues: CatalogImportIssue[]
} {
  const issues: CatalogImportIssue[] = []
  const parsed: CatalogItemInput[] = []
  const seenSku = new Set<string>()

  records.forEach((rec, row) => {
    const name = (rec.name ?? '').trim()
    const sku = (rec.sku ?? '').trim().slice(0, 64) || null
    const priceRaw = (rec.price ?? '').trim()
    const description = (rec.description ?? '').trim().slice(0, 2000)
    const active = parseActiveCell(rec.active ?? '')

    if (!name) {
      issues.push({ row, field: 'name', message: 'Nama produk wajib diisi.' })
    } else if (name.length > 160) {
      issues.push({ row, field: 'name', message: 'Nama produk maksimal 160 karakter.' })
    }

    if (sku) {
      const key = sku.toLowerCase()
      if (seenSku.has(key)) {
        issues.push({ row, field: 'sku', message: `SKU "${sku}" duplikat di data yang ditempel.` })
      } else {
        seenSku.add(key)
      }
    }

    const price = priceRaw ? parsePriceCell(priceRaw) : 0
    if (price === null) {
      issues.push({ row, field: 'price', message: 'Harga harus berupa angka valid (mis. 85000 atau Rp 85.000).' })
    }

    if (name && name.length <= 160 && price !== null) {
      parsed.push({ name, sku, price, description, currency: 'IDR', active })
    }
  })

  return { parsed, issues }
}

export function previewCatalogImport(records: CatalogImportRow[]): { issues: CatalogImportIssue[] } {
  if (records.length > CATALOG_IMPORT_MAX_ROWS) {
    return { issues: [{ row: 0, message: `Maksimal ${CATALOG_IMPORT_MAX_ROWS} baris sekali impor.` }] }
  }
  const { issues } = validateImportRows(records)
  return { issues }
}

export function commitCatalogImport(
  storage: DurableObjectStorage,
  records: CatalogImportRow[],
): { ok: true; created: number; updated: number } | { ok: false; issues: CatalogImportIssue[] } {
  if (records.length === 0) {
    return { ok: false, issues: [{ row: 0, message: 'Tidak ada baris untuk diimpor.' }] }
  }
  if (records.length > CATALOG_IMPORT_MAX_ROWS) {
    return { ok: false, issues: [{ row: 0, message: `Maksimal ${CATALOG_IMPORT_MAX_ROWS} baris sekali impor.` }] }
  }

  const { parsed, issues } = validateImportRows(records)
  if (issues.length > 0) return { ok: false, issues }

  let created = 0
  let updated = 0
  storage.transactionSync(() => {
    const sql = storage.sql
    for (const item of parsed) {
      let existingId: string | undefined
      if (item.sku) {
        existingId = sql
          .exec<{ id: string }>('SELECT id FROM sb_catalog WHERE LOWER(sku) = LOWER(?) LIMIT 1', item.sku)
          .toArray()[0]?.id
      }
      if (existingId) {
        upsertCatalogItem(sql, { ...item, id: existingId })
        updated++
      } else {
        upsertCatalogItem(sql, item)
        created++
      }
    }
  })

  return { ok: true, created, updated }
}
