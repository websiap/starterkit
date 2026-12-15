import type { Account, CipherRow, FolderRow, SetupInput, VaultStatus } from './contract'

// Runs inside the Db Durable Object. Every query filters by account, so another account's record answers like a
// missing one. Each write bumps the account's revision date: Bitwarden clients compare it to decide whether to sync.

const now = () => new Date().toISOString()
const ACCOUNT_COLUMNS = `id, email, name, password_hash, key, private_key, public_key, kdf, kdf_iterations AS kdfIterations,
  kdf_memory AS kdfMemory, kdf_parallelism AS kdfParallelism, security_stamp, revision_date, created_at, user_key_id`

function touch(sql: SqlStorage, accountId: string, at = now()) {
  sql.exec('UPDATE vaultkit_accounts SET revision_date = ? WHERE id = ?', at, accountId)
}

/**
 * Creates an account. While the vault is a spike only the first account may register (`closed` after that); invites
 * replace this rule later.
 */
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
  const row = sql.exec<{ id: string; email: string; created_at: string; revision_date: string }>(
    'SELECT id, email, created_at, revision_date FROM vaultkit_accounts WHERE user_id = ?', userId).toArray()[0]
  if (!row) return { exists: false }
  const count = (table: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE account_id = ?${table === 'vaultkit_ciphers' ? ' AND deleted_at IS NULL' : ''}`, row.id).one().n
  // Apps signed in: each Bitwarden client keeps one live refresh token (onboarding's "connect an app" step).
  const apps = sql.exec<{ n: number }>('SELECT count(*) AS n FROM vaultkit_refresh_tokens WHERE account_id = ? AND expires_at >= ?', row.id, Date.now()).one().n
  return { exists: true, email: row.email, createdAt: row.created_at, revisionDate: row.revision_date, items: count('vaultkit_ciphers'), folders: count('vaultkit_folders'), apps }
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

/**
 * Creates a cipher when `id` is null, otherwise replaces one the account owns. `data` is the client's JSON, stored
 * as is. A folder of another account is dropped (the item lands in "No folder"), as Bitwarden does.
 */
export function saveCipher(sql: SqlStorage, accountId: string, id: string | null, folderId: string | null, data: string): CipherRow | null {
  const folder = ownsFolder(sql, accountId, folderId) ? folderId : null
  const at = now()
  const row = id === null
    ? sql.exec<CipherRow>(`INSERT INTO vaultkit_ciphers (id, account_id, folder_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, crypto.randomUUID(), accountId, folder, data, at, at).toArray()[0]
    : sql.exec<CipherRow>(`UPDATE vaultkit_ciphers SET folder_id = ?, data = ?, updated_at = ? WHERE id = ? AND account_id = ?
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, folder, data, at, id, accountId).toArray()[0]
  if (row) touch(sql, accountId, at)
  return row ?? null
}

/** Moves a cipher to the trash (`soft`) or deletes it. */
export function deleteCipher(sql: SqlStorage, accountId: string, id: string, soft: boolean): boolean {
  const at = now()
  const done = soft
    ? sql.exec('UPDATE vaultkit_ciphers SET deleted_at = ?, updated_at = ? WHERE id = ? AND account_id = ? RETURNING id', at, at, id, accountId).toArray().length !== 0
    : sql.exec('DELETE FROM vaultkit_ciphers WHERE id = ? AND account_id = ? RETURNING id', id, accountId).toArray().length !== 0
  if (done) touch(sql, accountId, at)
  return done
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
