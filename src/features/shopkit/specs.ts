// Spesifikasi Produk in the Durable Object.
import type { FieldErrors } from './contract'
import type { SpecRow, SpecTable, SpecTableInput } from './spec'

export function listSpecTables(sql: SqlStorage): SpecTable[] {
  return sql.exec<{ id: number; name: string; rows: string; products: number }>(`SELECT t.id, t.name, t.rows,
      (SELECT count(*) FROM shopkit_products p WHERE p.spec_table_id = t.id AND p.archived_at IS NULL) AS products
    FROM shopkit_spec_tables t ORDER BY t.name COLLATE NOCASE`).toArray()
    .map((t) => ({ id: t.id, name: t.name, rows: JSON.parse(t.rows) as SpecRow[], products: t.products }))
}

/** Creates (`id` undefined) or replaces a table. Null for an unknown id. */
export function saveSpecTable(sql: SqlStorage, input: SpecTableInput, id?: number): SpecTable | FieldErrors | null {
  if (id !== undefined && !sql.exec('SELECT 1 FROM shopkit_spec_tables WHERE id = ?', id).toArray().length) return null
  if (sql.exec('SELECT 1 FROM shopkit_spec_tables WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, id ?? null).toArray().length) {
    return { errors: { name: 'Nama spesifikasi sudah dipakai.' } }
  }
  const now = Date.now()
  const target = id ?? sql.exec<{ id: number }>('INSERT INTO shopkit_spec_tables (name, rows, created_at, updated_at) VALUES (?, ?, ?, ?) RETURNING id',
    input.name, JSON.stringify(input.rows), now, now).one().id
  if (id !== undefined) sql.exec('UPDATE shopkit_spec_tables SET name = ?, rows = ?, updated_at = ? WHERE id = ?', input.name, JSON.stringify(input.rows), now, id)
  return listSpecTables(sql).find((t) => t.id === target)!
}

/** Deletes a table; its products simply show none. */
export function deleteSpecTable(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM shopkit_spec_tables WHERE id = ?', id).rowsWritten > 0
}

/** The table a product shows, if any. */
export function specOf(sql: SqlStorage, tableId: number | null | undefined): { name: string; rows: SpecRow[] } | null {
  if (!tableId) return null
  const t = sql.exec<{ name: string; rows: string }>('SELECT name, rows FROM shopkit_spec_tables WHERE id = ?', tableId).toArray()[0]
  return t ? { name: t.name, rows: JSON.parse(t.rows) as SpecRow[] } : null
}
