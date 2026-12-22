// API keys, what the Karakeep app signs in with (docs/keepit/SPEC.md, "Accounts and API keys"). A key is
// `kp_<keyId>_<secret>`. Only an HMAC of the secret is stored, under AUTH_PEPPER. Runs inside the Durable Object.
import { activeAccount } from '@/features/auth/server'
import type { AuthUser } from '@/features/auth/contract'
import type { CreatedApiKey } from './contract'
import { newId, randomText } from './ids'

const KEY = /^kp_([0-9A-Za-z]{22})_([0-9A-Za-z]{43})$/
const encoder = new TextEncoder()

const hmacKey = (pepper: string) =>
  crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
/** The key id is signed too, so a hash is worth nothing on another row; the label keeps it apart from other uses of the pepper. */
const signed = (keyId: string, secret: string) => encoder.encode(`keepit-api-key\n${keyId}\n${secret}`)
const toHex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, pair => parseInt(pair, 16))

/** Makes a key for an account. The answer is the only place its secret ever appears. */
export async function createApiKey(sql: SqlStorage, pepper: string, userId: number, name: string): Promise<CreatedApiKey> {
  const keyId = newId()
  const secret = randomText(43)
  const hash = toHex(await crypto.subtle.sign('HMAC', await hmacKey(pepper), signed(keyId, secret)))
  const scopes = ['fullaccess']
  const row = sql.exec<{ id: string; created_at: string }>(
    'INSERT INTO kp_api_keys (id, user_id, key_id, hash, name, scopes) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, created_at',
    newId(), userId, keyId, hash, name, JSON.stringify(scopes)).one()
  return { id: row.id, name, key: `kp_${keyId}_${secret}`, createdAt: row.created_at, scopes }
}

/**
 * The account behind a key and the key's row id, or null: a malformed, unknown, or wrong key, or an account that is
 * disabled or must change its password first (an admin reset it, so its old keys must not go on working meanwhile).
 */
export async function keyUser(sql: SqlStorage, pepper: string, key: string): Promise<{ user: AuthUser; apiKeyId: string } | null> {
  const [, keyId, secret] = KEY.exec(key) ?? []
  if (!keyId || !secret) return null
  const row = sql.exec<{ id: string; user_id: number; hash: string }>('SELECT id, user_id, hash FROM kp_api_keys WHERE key_id = ?', keyId).toArray()[0]
  // `verify` compares in constant time.
  if (!row || !await crypto.subtle.verify('HMAC', await hmacKey(pepper), fromHex(row.hash), signed(keyId, secret))) return null
  const account = activeAccount(sql, row.user_id)
  return account && !account.user.must_change_password ? { user: account.user, apiKeyId: row.id } : null
}
