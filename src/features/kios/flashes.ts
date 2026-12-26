// Flash sales in the database (SPEC 17). Runs only inside the Durable Object. A product has at most one sale that has
// not ended; ended ones stay, since order items name the sale their price came from.
import type { FlashInput, FlashSale } from './flash'

type FlashRow = { id: number; price: number; starts_at: number; ends_at: number; quota: number | null; sold: number }

/** The product's sale that has not ended, scheduled or running. */
export function flashOf(sql: SqlStorage, productId: number, now = Date.now()): FlashSale | null {
  const r = sql.exec<FlashRow>(`SELECT id, price, starts_at, ends_at, quota, sold FROM kios_flash_sales WHERE product_id = ? AND ends_at > ?
    ORDER BY id DESC LIMIT 1`, productId, now).toArray()[0]
  return r ? { id: r.id, price: r.price, startsAt: r.starts_at, endsAt: r.ends_at, quota: r.quota, sold: r.sold } : null
}

/** Ends the product's sale now; one that never started is removed. False: there is none. */
export function stopFlash(sql: SqlStorage, productId: number, now = Date.now()): boolean {
  const sale = flashOf(sql, productId, now)
  if (!sale) return false
  if (sale.startsAt > now && sale.sold === 0) sql.exec('DELETE FROM kios_flash_sales WHERE id = ?', sale.id)
  else sql.exec('UPDATE kios_flash_sales SET starts_at = min(starts_at, ? - 1), ends_at = ?, updated_at = ? WHERE id = ?', now, now, now, sale.id)
  return true
}

/** Saves the form's sale: changes the one that has not ended (units sold stay counted), starts one, or stops it. */
export function saveFlash(sql: SqlStorage, productId: number, input: FlashInput | null, now = Date.now()) {
  if (!input) { stopFlash(sql, productId, now); return }
  const sale = flashOf(sql, productId, now)
  if (!sale) {
    sql.exec('INSERT INTO kios_flash_sales (product_id, price, starts_at, ends_at, quota, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      productId, input.price, input.startsAt, input.endsAt, input.quota, now, now)
  } else if (sale.price !== input.price || sale.startsAt !== input.startsAt || sale.endsAt !== input.endsAt || sale.quota !== input.quota) {
    sql.exec('UPDATE kios_flash_sales SET price = ?, starts_at = ?, ends_at = ?, quota = ?, updated_at = ? WHERE id = ?',
      input.price, input.startsAt, input.endsAt, input.quota, now, sale.id)
  }
}

/** Counts units sold at a sale price, or gives them back (negative). A late payment may pass the quota (SPEC 17). */
export const countFlash = (sql: SqlStorage, saleId: number, units: number) =>
  sql.exec('UPDATE kios_flash_sales SET sold = max(0, sold + ?) WHERE id = ?', units, saleId)
