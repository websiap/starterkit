import type { Merchant, MerchantInput } from './contract'

// Runs inside the Db Durable Object. Cryptography (sealing secrets, hashing keys) happens in the route before
// the call, so these functions stay synchronous.

type MerchantRow = {
  id: string; name: string; active: number; api_key_prefix: string | null; callback_secret_sealed: string | null
  callback_url: string | null; created_at: number; updated_at: number
}

const SELECT = `SELECT m.id, m.name, m.active, m.api_key_prefix, m.callback_secret_sealed, m.callback_url, m.created_at, m.updated_at FROM gb_merchants m`

const toMerchant = (row: MerchantRow): Merchant => ({
  id: row.id, name: row.name, active: row.active === 1, api_key_prefix: row.api_key_prefix,
  has_callback_secret: row.callback_secret_sealed !== null, callback_url: row.callback_url, created_at: row.created_at, updated_at: row.updated_at,
})

export function listMerchants(sql: SqlStorage): Merchant[] {
  return sql.exec<MerchantRow>(`${SELECT} ORDER BY m.created_at, m.id`).toArray().map(toMerchant)
}

export function getMerchant(sql: SqlStorage, id: string): Merchant | null {
  const row = sql.exec<MerchantRow>(`${SELECT} WHERE m.id = ?`, id).toArray()[0]
  return row ? toMerchant(row) : null
}

export function createMerchant(sql: SqlStorage, id: string, input: MerchantInput, now: number): Merchant {
  sql.exec(`INSERT INTO gb_merchants (id, name, active, callback_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)`, id, input.name, input.active ? 1 : 0, input.callback_url, now, now)
  return getMerchant(sql, id)!
}

export function updateMerchant(sql: SqlStorage, id: string, input: MerchantInput, now: number): Merchant | null {
  sql.exec(`UPDATE gb_merchants SET name = ?, active = ?, callback_url = ?, updated_at = ? WHERE id = ?`,
    input.name, input.active ? 1 : 0, input.callback_url, now, id)
  return getMerchant(sql, id)
}

/** Deletes the merchant with its invoices and callback queue (ON DELETE CASCADE). */
export function deleteMerchant(sql: SqlStorage, id: string): boolean {
  return sql.exec('DELETE FROM gb_merchants WHERE id = ? RETURNING id', id).toArray().length !== 0
}

/** Replaces the API key pair. The old key stops working immediately. */
export function setApiKey(sql: SqlStorage, id: string, keyHash: string, keyPrefix: string, secretSealed: string, now: number): boolean {
  return sql.exec('UPDATE gb_merchants SET api_key_hash = ?, api_key_prefix = ?, api_secret_sealed = ?, updated_at = ? WHERE id = ? RETURNING id',
    keyHash, keyPrefix, secretSealed, now, id).toArray().length !== 0
}

export function setCallbackSecret(sql: SqlStorage, id: string, secretSealed: string, now: number): boolean {
  return sql.exec('UPDATE gb_merchants SET callback_secret_sealed = ?, updated_at = ? WHERE id = ? RETURNING id',
    secretSealed, now, id).toArray().length !== 0
}

/** Merchant behind an API key, for the external API. Inactive merchants are refused. */
export function merchantForApiKey(sql: SqlStorage, keyHash: string): { id: string; api_secret_sealed: string } | null {
  return sql.exec<{ id: string; api_secret_sealed: string }>(`SELECT gb_merchants.id, gb_merchants.api_secret_sealed FROM gb_merchants
    WHERE gb_merchants.api_key_hash = ? AND gb_merchants.api_secret_sealed IS NOT NULL AND gb_merchants.active = 1`, keyHash).toArray()[0] ?? null
}
