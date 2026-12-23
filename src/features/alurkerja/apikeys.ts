// Keys of the REST API (`/api/v1`). Made by an admin and shown once; only the SHA-256 is stored. A key acts as the admin
// who made it and stops working when that account is inactive or a guest. Runs inside the Durable Object.

import { logActivity } from './activity'
import type { ApiKey, ApiKeyInput, ApiScope } from './contract-automation'
import { getMembership } from './server'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }
type Row = { id: number; name: string; prefix: string; scopes: string; created_by_name: string; created_at: number; last_used_at: number | null; revoked_at: number | null }

const HOUR = 3_600_000

const select = `SELECT k.id, k.name, k.prefix, k.scopes, COALESCE(NULLIF(u.display_name, ''), u.username) AS created_by_name,
  k.created_at, k.last_used_at, k.revoked_at FROM ak_api_keys k JOIN users u ON u.id = k.created_by`

const mapKey = (row: Row): ApiKey => ({
  id: row.id, name: row.name, prefix: row.prefix, scopes: row.scopes.split(' ') as ApiScope[],
  createdByName: row.created_by_name, createdAt: row.created_at, lastUsedAt: row.last_used_at, revokedAt: row.revoked_at,
})

export const listApiKeys = (sql: SqlStorage): ApiKey[] => sql.exec<Row>(`${select} ORDER BY k.id DESC`).toArray().map(mapKey)

export function createApiKey(sql: SqlStorage, actorId: number, input: ApiKeyInput, secret: { hash: string; prefix: string }, now: number): ApiKey {
  const { id } = sql.exec<{ id: number }>(
    'INSERT INTO ak_api_keys (name, key_hash, prefix, scopes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    input.name, secret.hash, secret.prefix, input.write ? 'read write' : 'read', actorId, now,
  ).one()
  logActivity(sql, actorId, 'api_key.created', 'org', null, `Membuat kunci API "${input.name}"`, { keyId: id }, now)
  return mapKey(sql.exec<Row>(`${select} WHERE k.id = ?`, id).one())
}

export function revokeApiKey(sql: SqlStorage, actorId: number, id: number, now: number): Result<{ revoked: true }> {
  const row = sql.exec<{ name: string }>('UPDATE ak_api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL RETURNING name', now, id).toArray()[0]
  if (!row) return { ok: false, status: 404, error: 'Kunci API tidak ditemukan.' }
  logActivity(sql, actorId, 'api_key.revoked', 'org', null, `Mencabut kunci API "${row.name}"`, { keyId: id }, now)
  return { ok: true, data: { revoked: true } }
}

/** Whose key this is and what it may do, or null. `stale`: its last use was recorded more than an hour ago (`touchApiKey`). */
export function checkApiKey(sql: SqlStorage, hash: string, now: number): { id: number; userId: number; scopes: ApiScope[]; stale: boolean } | null {
  const row = sql.exec<{ id: number; scopes: string; created_by: number; last_used_at: number | null }>(
    `SELECT k.id, k.scopes, k.created_by, k.last_used_at FROM ak_api_keys k JOIN users u ON u.id = k.created_by
     WHERE k.key_hash = ? AND k.revoked_at IS NULL AND u.active = 1`,
    hash,
  ).toArray()[0]
  if (!row || (getMembership(sql, row.created_by)?.orgRole ?? 'guest') === 'guest') return null
  return { id: row.id, userId: row.created_by, scopes: row.scopes.split(' ') as ApiScope[], stale: now - (row.last_used_at ?? 0) > HOUR }
}

export function touchApiKey(sql: SqlStorage, id: number, now: number): void {
  sql.exec('UPDATE ak_api_keys SET last_used_at = ? WHERE id = ?', now, id)
}
