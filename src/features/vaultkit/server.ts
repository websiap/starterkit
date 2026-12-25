import { clearAttemptKeys, reserveAttemptKeys } from '@/features/auth/server'
import type { Account, CipherRow, FolderRow, KdfParams, KnownRevision, SetupInput, VaultStatus } from './contract'

// Runs inside the Db Durable Object. Every query filters by account, so another account's record answers like a
// missing one. Each write bumps the account's revision date: Bitwarden clients compare it to decide whether to sync.

const now = () => new Date().toISOString()
const ACCOUNT_COLUMNS = `id, email, name, password_hash, key, private_key, public_key, kdf, kdf_iterations AS kdfIterations,
  kdf_memory AS kdfMemory, kdf_parallelism AS kdfParallelism, security_stamp, revision_date, created_at, user_key_id`

function touch(sql: SqlStorage, accountId: string, at = now()) {
  sql.exec('UPDATE vaultkit_accounts SET revision_date = ? WHERE id = ?', at, accountId)
}

/**
 * Links vaults made before they belonged to starter accounts (migration vaultkit_0003_accounts). The only admin without
 * an email takes the only vault's email when that is the whole picture (the spike's deploy); then each unlinked vault
 * goes to the account with its email. Anything less clear stays unlinked and cannot log in.
 */
export const ADOPT_SPIKE_VAULT = `UPDATE users SET email = (SELECT lower(email) FROM vaultkit_accounts)
    WHERE role = 'admin' AND email IS NULL
      AND (SELECT count(*) FROM users WHERE role = 'admin' AND email IS NULL) = 1
      AND (SELECT count(*) FROM vaultkit_accounts WHERE user_id IS NULL) = 1
      AND (SELECT count(*) FROM vaultkit_accounts) = 1
      AND NOT EXISTS (SELECT 1 FROM users JOIN vaultkit_accounts v ON users.email = v.email);
  UPDATE vaultkit_accounts SET user_id = (SELECT id FROM users WHERE users.email = vaultkit_accounts.email)
    WHERE user_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE users.email = vaultkit_accounts.email)
      AND NOT EXISTS (SELECT 1 FROM vaultkit_accounts other WHERE other.user_id = (SELECT id FROM users WHERE users.email = vaultkit_accounts.email));`

/**
 * Turns on the vault of starter account `userId` with keys its browser made. The email is the account's, never the
 * request's. `exists`: the account has a vault; `taken`: an older vault holds that email; `no-email`: the account has none.
 */
export function setup(sql: SqlStorage, userId: number, input: SetupInput): 'ok' | 'exists' | 'taken' | 'no-email' {
  const user = sql.exec<{ email: string | null }>('SELECT email FROM users WHERE id = ?', userId).toArray()[0]
  if (!user?.email) return 'no-email'
  if (sql.exec('SELECT 1 FROM vaultkit_accounts WHERE user_id = ?', userId).toArray().length) return 'exists'
  if (sql.exec('SELECT 1 FROM vaultkit_accounts WHERE email = ?', user.email).toArray().length) return 'taken'
  const at = now()
  sql.exec(`INSERT INTO vaultkit_accounts (id, user_id, email, name, password_hash, key, private_key, public_key, kdf, kdf_iterations,
      kdf_memory, kdf_parallelism, security_stamp, revision_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  crypto.randomUUID(), userId, user.email.toLowerCase(), user.email.toLowerCase(), input.passwordHash, input.key, input.privateKey,
  input.publicKey, input.kdf, input.kdfIterations, input.kdfMemory, input.kdfParallelism, crypto.randomUUID(), at, at)
  return 'ok'
}

/** The vault of starter account `userId`, for the vault page (/app). */
export function status(sql: SqlStorage, userId: number): VaultStatus {
  const row = sql.exec<KdfParams & { id: string; email: string; created_at: string; revision_date: string; disabled_at: string | null }>(
    `SELECT ${ACCOUNT_COLUMNS}, disabled_at FROM vaultkit_accounts WHERE user_id = ?`, userId).toArray()[0]
  if (!row) return { exists: false }
  const count = (table: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE account_id = ?${table === 'vaultkit_ciphers' ? ' AND deleted_at IS NULL' : ''}`, row.id).one().n
  // Apps signed in: each Bitwarden client keeps one live refresh token (onboarding's "connect an app" step).
  const apps = sql.exec<{ n: number }>('SELECT count(*) AS n FROM vaultkit_refresh_tokens WHERE account_id = ? AND expires_at >= ?', row.id, Date.now()).one().n
  const kdf = { kdf: row.kdf, kdfIterations: row.kdfIterations, kdfMemory: row.kdfMemory, kdfParallelism: row.kdfParallelism }
  return { exists: true, disabled: row.disabled_at !== null, email: row.email, kdf, createdAt: row.created_at, revisionDate: row.revision_date, items: count('vaultkit_ciphers'), folders: count('vaultkit_folders'), apps }
}

// A vault may log in only while it belongs to an active starter account and is not disabled. Every login, refresh, and
// Bearer check finds its account through these two, so a disabled one is refused at once, tokens issued before included.
const MAY_LOG_IN = `user_id IS NOT NULL AND disabled_at IS NULL
  AND EXISTS (SELECT 1 FROM users WHERE users.id = vaultkit_accounts.user_id AND users.active = 1)`

/** The vault with `email` that may log in, or null. */
export function accountByEmail(sql: SqlStorage, email: string): Account | null {
  return sql.exec<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM vaultkit_accounts WHERE email = ? AND ${MAY_LOG_IN}`, email).toArray()[0] ?? null
}

/** The vault `id` if it may log in, or null. */
export function accountById(sql: SqlStorage, id: string): Account | null {
  return sql.exec<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM vaultkit_accounts WHERE id = ? AND ${MAY_LOG_IN}`, id).toArray()[0] ?? null
}

/**
 * The web vault's calls come with a starter session: runs `run` with the vault of account `userId`, or says why not. The
 * session itself (an active account) is checked before the route.
 */
export function forUser<T>(sql: SqlStorage, userId: number, run: (accountId: string) => T): T | 'no-vault' | 'disabled' {
  const row = sql.exec<{ id: string; disabled_at: string | null }>('SELECT id, disabled_at FROM vaultkit_accounts WHERE user_id = ?', userId).toArray()[0]
  return !row ? 'no-vault' : row.disabled_at !== null ? 'disabled' : run(row.id)
}

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
const MAX_IP_ATTEMPTS = 50
// Five tries per email and address; and a ceiling per address, so one caller cannot fill the table with made-up emails.
const loginKeys = (email: string, client: string) => [`vaultkit:login:${client}:${email}`, `vaultkit:client:${client}`] as const
const unlockKey = (accountId: string) => `vaultkit:unlock:${accountId}`

/** Counts a login attempt with a master password and finds its vault; `limited` after too many wrong ones. */
export function loginAttempt(storage: Storage, email: string, client: string): { limited: string } | { account: Account | null } {
  const [login, address] = loginKeys(email, client)
  const limited = storage.transactionSync(() => reserveAttemptKeys(storage.sql, [login, [address, MAX_IP_ATTEMPTS]]))
  return limited ? { limited: limited.error } : { account: accountByEmail(storage.sql, email) }
}

export const loginPassed = (sql: SqlStorage, email: string, client: string) => clearAttemptKeys(sql, [...loginKeys(email, client)])

/** Counts an attempt to unlock on the web and gives what the check needs; `limited` after too many wrong ones. */
export function unlockAttempt(storage: Storage, userId: number): { limited: string } | { passwordHash: string; key: string } | 'no-vault' | 'disabled' {
  return forUser(storage.sql, userId, id => {
    const limited = storage.transactionSync(() => reserveAttemptKeys(storage.sql, [unlockKey(id)]))
    if (limited) return { limited: limited.error }
    return storage.sql.exec<{ passwordHash: string; key: string }>('SELECT password_hash AS passwordHash, key FROM vaultkit_accounts WHERE id = ?', id).one()
  })
}

export const unlockPassed = (sql: SqlStorage, userId: number) => { forUser(sql, userId, id => clearAttemptKeys(sql, [unlockKey(id)])) }

/** Stores a refresh token by its SHA-256 (hex), dropping the expired ones. */
export function saveRefreshToken(sql: SqlStorage, tokenHash: string, accountId: string, expiresAt: number) {
  sql.exec('DELETE FROM vaultkit_refresh_tokens WHERE expires_at < ?', Date.now())
  sql.exec('INSERT INTO vaultkit_refresh_tokens (token_hash, account_id, expires_at) VALUES (?, ?, ?)', tokenHash, accountId, expiresAt)
}

export function refreshTokenAccount(sql: SqlStorage, tokenHash: string): string | null {
  return sql.exec<{ account_id: string }>('SELECT account_id FROM vaultkit_refresh_tokens WHERE token_hash = ? AND expires_at >= ?',
    tokenHash, Date.now()).toArray()[0]?.account_id ?? null
}

/** Records the user key's id once; the same id again is fine, another one is refused. */
export function setUserKeyId(sql: SqlStorage, accountId: string, userKeyId: string): boolean {
  const current = sql.exec<{ user_key_id: string | null }>('SELECT user_key_id FROM vaultkit_accounts WHERE id = ?', accountId).toArray()[0]
  if (!current) return false
  if (current.user_key_id !== null) return current.user_key_id === userKeyId
  sql.exec('UPDATE vaultkit_accounts SET user_key_id = ? WHERE id = ?', userKeyId, accountId)
  touch(sql, accountId)
  return true
}

export function vault(sql: SqlStorage, accountId: string): { ciphers: CipherRow[]; folders: FolderRow[] } {
  return {
    ciphers: sql.exec<CipherRow>('SELECT id, folder_id, data, created_at, updated_at, deleted_at FROM vaultkit_ciphers WHERE account_id = ?', accountId).toArray(),
    folders: sql.exec<FolderRow>('SELECT id, name, created_at, updated_at FROM vaultkit_folders WHERE account_id = ?', accountId).toArray(),
  }
}

const ownsFolder = (sql: SqlStorage, accountId: string, folderId: string | null) =>
  folderId === null || sql.exec('SELECT 1 FROM vaultkit_folders WHERE id = ? AND account_id = ?', folderId, accountId).toArray().length !== 0

export function cipher(sql: SqlStorage, accountId: string, id: string): CipherRow | null {
  return sql.exec<CipherRow>('SELECT id, folder_id, data, created_at, updated_at, deleted_at FROM vaultkit_ciphers WHERE id = ? AND account_id = ?', id, accountId).toArray()[0] ?? null
}

/** Now, or just after `previous`: two changes of an item never share a revision date, which tells them apart. */
const after = (previous: string | undefined) => new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString()

/**
 * Creates a cipher when `id` is null, otherwise replaces one the account owns. `data` is the client's JSON, stored
 * as is. A folder of another account is dropped (the item lands in "No folder"), as Bitwarden does. With `known`, an item
 * that changed since then is left alone (`stale`).
 */
export function saveCipher(sql: SqlStorage, accountId: string, id: string | null, folderId: string | null, data: string, known: KnownRevision | null = null): CipherRow | 'stale' | null {
  const folder = ownsFolder(sql, accountId, folderId) ? folderId : null
  const current = id === null ? null : cipher(sql, accountId, id)
  if (current && known && Math.abs(Date.parse(current.updated_at) - known.date) > (known.exact ? 0 : 1000)) return 'stale'
  const at = after(current?.updated_at)
  const row = id === null
    ? sql.exec<CipherRow>(`INSERT INTO vaultkit_ciphers (id, account_id, folder_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, crypto.randomUUID(), accountId, folder, data, at, at).toArray()[0]
    : sql.exec<CipherRow>(`UPDATE vaultkit_ciphers SET folder_id = ?, data = ?, updated_at = ? WHERE id = ? AND account_id = ?
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, folder, data, at, id, accountId).toArray()[0]
  if (row) touch(sql, accountId, at)
  return row ?? null
}

/** Moves a cipher to the trash, or back out of it. */
export function setTrashed(sql: SqlStorage, accountId: string, id: string, trashed: boolean): CipherRow | null {
  const current = cipher(sql, accountId, id)
  if (!current) return null
  const at = after(current.updated_at)
  const row = sql.exec<CipherRow>(`UPDATE vaultkit_ciphers SET deleted_at = ?, updated_at = ? WHERE id = ? AND account_id = ?
    RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, trashed ? at : null, at, id, accountId).one()
  touch(sql, accountId, at)
  return row
}

/** Deletes a cipher for good. `trashedOnly` (the web): only one that is in the trash. */
export function deleteCipher(sql: SqlStorage, accountId: string, id: string, trashedOnly = false): 'ok' | 'missing' | 'not-trashed' {
  const current = cipher(sql, accountId, id)
  if (!current) return 'missing'
  if (trashedOnly && current.deleted_at === null) return 'not-trashed'
  sql.exec('DELETE FROM vaultkit_ciphers WHERE id = ? AND account_id = ?', id, accountId)
  touch(sql, accountId)
  return 'ok'
}

export function saveFolder(sql: SqlStorage, accountId: string, id: string | null, name: string): FolderRow | null {
  const at = now()
  const row = id === null
    ? sql.exec<FolderRow>('INSERT INTO vaultkit_folders (id, account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id, name, created_at, updated_at',
      crypto.randomUUID(), accountId, name, at, at).toArray()[0]
    : sql.exec<FolderRow>('UPDATE vaultkit_folders SET name = ?, updated_at = ? WHERE id = ? AND account_id = ? RETURNING id, name, created_at, updated_at',
      name, at, id, accountId).toArray()[0]
  if (row) touch(sql, accountId, at)
  return row ?? null
}

export function deleteFolder(sql: SqlStorage, accountId: string, id: string): boolean {
  if (!sql.exec('DELETE FROM vaultkit_folders WHERE id = ? AND account_id = ? RETURNING id', id, accountId).toArray().length) return false
  sql.exec('UPDATE vaultkit_ciphers SET folder_id = NULL WHERE folder_id = ? AND account_id = ?', id, accountId)
  touch(sql, accountId)
  return true
}
