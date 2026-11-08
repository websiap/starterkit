import type { Merchant, MerchantInput } from './contract'

// Runs inside the Db Durable Object. Every dashboard query filters by owner, so a merchant that belongs
// to someone else behaves exactly like a missing one. Cryptography (sealing secrets, hashing keys) happens
// in the route before the call, so these functions stay synchronous.

type MerchantRow = {
  id: string; name: string; active: number; api_key_prefix: string | null; callback_secret_sealed: string | null
  callback_url: string | null; qris_payload: string | null; outlet_id: string | null; outlet_name: string | null
  created_at: number; updated_at: number; gobiz_status: 'active' | 'expired' | null
}

const SELECT = `SELECT m.id, m.name, m.active, m.api_key_prefix, m.callback_secret_sealed, m.callback_url, m.qris_payload, m.outlet_id, m.outlet_name,
  m.created_at, m.updated_at, s.status AS gobiz_status FROM gb_merchants m LEFT JOIN gb_gobiz_sessions s ON s.merchant_id = m.id`

const toMerchant = (row: MerchantRow): Merchant => ({
  id: row.id, name: row.name, active: row.active === 1, api_key_prefix: row.api_key_prefix,
  has_callback_secret: row.callback_secret_sealed !== null, callback_url: row.callback_url, qris_payload: row.qris_payload,
  outlet_id: row.outlet_id, outlet_name: row.outlet_name, gobiz_status: row.gobiz_status, created_at: row.created_at, updated_at: row.updated_at,
})

export function listMerchants(sql: SqlStorage, userId: number): Merchant[] {
  return sql.exec<MerchantRow>(`${SELECT} WHERE m.user_id = ? ORDER BY m.created_at, m.id`, userId).toArray().map(toMerchant)
}

export function getMerchant(sql: SqlStorage, userId: number, id: string): Merchant | null {
  const row = sql.exec<MerchantRow>(`${SELECT} WHERE m.id = ? AND m.user_id = ?`, id, userId).toArray()[0]
  return row ? toMerchant(row) : null
}

export function createMerchant(sql: SqlStorage, userId: number, id: string, input: MerchantInput, now: number): Merchant {
  sql.exec(`INSERT INTO gb_merchants (id, user_id, name, active, callback_url, qris_payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, id, userId, input.name, input.active ? 1 : 0, input.callback_url, input.qris_payload, now, now)
  return getMerchant(sql, userId, id)!
}

export function updateMerchant(sql: SqlStorage, userId: number, id: string, input: MerchantInput, now: number): Merchant | null {
  sql.exec(`UPDATE gb_merchants SET name = ?, active = ?, callback_url = ?, qris_payload = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    input.name, input.active ? 1 : 0, input.callback_url, input.qris_payload, now, id, userId)
  return getMerchant(sql, userId, id)
}

/** Deletes the merchant with its invoices and callback queue (ON DELETE CASCADE). */
export function deleteMerchant(sql: SqlStorage, userId: number, id: string): boolean {
  return sql.exec('DELETE FROM gb_merchants WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length !== 0
}

/** Replaces the API key pair. The old key stops working immediately. */
export function setApiKey(sql: SqlStorage, userId: number, id: string, keyHash: string, keyPrefix: string, secretSealed: string, now: number): boolean {
  return sql.exec('UPDATE gb_merchants SET api_key_hash = ?, api_key_prefix = ?, api_secret_sealed = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING id',
    keyHash, keyPrefix, secretSealed, now, id, userId).toArray().length !== 0
}

export function setCallbackSecret(sql: SqlStorage, userId: number, id: string, secretSealed: string, now: number): boolean {
  return sql.exec('UPDATE gb_merchants SET callback_secret_sealed = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING id',
    secretSealed, now, id, userId).toArray().length !== 0
}

/** Merchant behind an API key, for the external API. Inactive merchants and inactive owners are refused. */
export function merchantForApiKey(sql: SqlStorage, keyHash: string): { id: string; api_secret_sealed: string } | null {
  return sql.exec<{ id: string; api_secret_sealed: string }>(`SELECT gb_merchants.id, gb_merchants.api_secret_sealed FROM gb_merchants
    JOIN users ON users.id = gb_merchants.user_id
    WHERE gb_merchants.api_key_hash = ? AND gb_merchants.api_secret_sealed IS NOT NULL AND gb_merchants.active = 1 AND users.active = 1`, keyHash).toArray()[0] ?? null
}
