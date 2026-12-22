// API keys, what the Karakeep app signs in with (docs/keepit/SPEC.md, "Accounts and API keys"). A key is
// `kp_<keyId>_<secret>`. Only an HMAC of the secret is stored, under AUTH_PEPPER. Runs inside the Durable Object.
import { activeAccount, clearAttemptKeys, loginValue, reserveAttemptKeys, verifyPassword } from '@/features/auth/server'
import type { AuthUser } from '@/features/auth/contract'
import { getSetting } from '@/features/settings/read'
import type { ApiKeySummary, CreatedApiKey } from './contract'
import { notFound, type Failure } from './failure'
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
  return { id: row.id, name, key: `kp_${keyId}_${secret}`, createdAt: new Date(row.created_at), scopes }
}

/** What the starter's login allows per account name in its window (`MAX_NAME_ATTEMPTS` in auth/server.ts). */
const MAX_NAME_ATTEMPTS = 50
/** The web login's own counters, so the app gives nobody extra guesses. */
export const attemptKeys = (clientKey: string, email: string): { keys: string[]; limits: (string | [key: string, max: number])[] } => {
  const keys = [`client:${clientKey}`, `email:${email}`] as const
  return { keys: [...keys], limits: [keys[0], [keys[1], MAX_NAME_ATTEMPTS]] }
}
export const TOO_MANY: Failure = { error: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Try again later.' }
const UNAUTHORIZED: Failure = { error: 'UNAUTHORIZED' }

/**
 * Signs the app in: a new key for an email and password. Attempts count together with the web login's (the same keys),
 * so the app gives nobody extra guesses.
 */
export async function exchangeKey(storage: DurableObjectStorage, pepper: string, input: { name: string; email: string; password: string }, clientKey: string): Promise<CreatedApiKey | Failure> {
  const { sql } = storage
  const email = loginValue(input.email)
  if (!email || !input.password || input.password.length > 128) return UNAUTHORIZED
  const attempts = attemptKeys(clientKey, email)
  if (storage.transactionSync(() => reserveAttemptKeys(sql, attempts.limits))) return TOO_MANY
  const id = sql.exec<{ id: number }>('SELECT id FROM users WHERE email = ?', email).toArray()[0]?.id
  const before = id === undefined ? null : activeAccount(sql, id)
  // Without an account the empty hash still costs a full derivation, so the time taken does not tell who has one.
  const { ok } = await verifyPassword(input.password, before?.passwordHash ?? '', pepper)
  // Read again: the account may have changed while the password was checked.
  const account = id === undefined ? null : activeAccount(sql, id)
  if (!ok || !before || account?.passwordHash !== before.passwordHash) return UNAUTHORIZED
  if (account.user.role !== 'admin' && getSetting(sql, 'auth.loginMode') === 'google-only') return UNAUTHORIZED
  clearAttemptKeys(sql, attempts.keys)
  if (account.user.must_change_password) return { error: 'FORBIDDEN', message: 'Change your password on the website first, then sign in here.' }
  return createApiKey(sql, pepper, account.user.id, input.name)
}

/** Whether a pasted key works. Wrong ones are counted per caller; a right one costs nothing. */
export async function validateKey(storage: DurableObjectStorage, pepper: string, key: string, clientKey: string): Promise<null | Failure> {
  if (await keyUser(storage.sql, pepper, key)) return null
  return storage.transactionSync(() => reserveAttemptKeys(storage.sql, [[`keepit-key:${clientKey}`, 30]])) ? TOO_MANY : UNAUTHORIZED
}

export const listKeys = (sql: SqlStorage, userId: number): ApiKeySummary[] =>
  sql.exec<ApiKeySummary>('SELECT id, name, created_at, last_used_at FROM kp_api_keys WHERE user_id = ? ORDER BY created_at DESC, id', userId).toArray()

export function revokeKey(sql: SqlStorage, userId: number, id: string): null | Failure {
  return sql.exec('DELETE FROM kp_api_keys WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length ? null : notFound('API key')
}

/** Notes that a key is in use. Called at most once a day per key (`stale` below), to keep reads free of writes. */
export function touchKey(sql: SqlStorage, id: string): null {
  sql.exec('UPDATE kp_api_keys SET last_used_at = ? WHERE id = ?', new Date().toISOString(), id)
  return null
}

/**
 * The account behind a key, the key's row id, and whether `touchKey` is due; or null: a malformed, unknown, or wrong key, or an account that is
 * disabled or must change its password first (an admin reset it, so its old keys must not go on working meanwhile).
 */
export async function keyUser(sql: SqlStorage, pepper: string, key: string): Promise<{ user: AuthUser; apiKeyId: string; stale: boolean } | null> {
  const [, keyId, secret] = KEY.exec(key) ?? []
  if (!keyId || !secret) return null
  const row = sql.exec<{ id: string; user_id: number; hash: string; last_used_at: string | null }>('SELECT id, user_id, hash, last_used_at FROM kp_api_keys WHERE key_id = ?', keyId).toArray()[0]
  // `verify` compares in constant time.
  if (!row || !await crypto.subtle.verify('HMAC', await hmacKey(pepper), fromHex(row.hash), signed(keyId, secret))) return null
  const account = activeAccount(sql, row.user_id)
  if (!account || account.user.must_change_password) return null
  return { user: account.user, apiKeyId: row.id, stale: !row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 24 * 60 * 60 * 1000 }
}
