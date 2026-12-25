import { clearAttemptKeys, reserveAttemptKeys } from '@/features/auth/server'
import { MAX_FOLDERS, MAX_ITEMS, TRASH_MS, type Account, type CipherRow, type FolderRow, type ImportInput, type KdfParams, type KnownRevision, type NewSecret, type Proof, type SetupInput, type VaultStatus } from './contract'

// Runs inside the Db Durable Object. Every query filters by account, so another account's record answers like a
// missing one. Each write bumps the account's revision date: Bitwarden clients compare it to decide whether to sync.

const now = () => new Date().toISOString()
const ACCOUNT_COLUMNS = `id, email, name, password_hash, key, private_key, public_key, kdf, kdf_iterations AS kdfIterations,
  kdf_memory AS kdfMemory, kdf_parallelism AS kdfParallelism, security_stamp, revision_date, created_at, user_key_id`

/** Marks the account as changed at the end of a write, and empties its old trash with it. */
function touch(sql: SqlStorage, accountId: string, at = now()) {
  deleteOldTrash(sql, accountId)
  sql.exec('UPDATE vaultkit_accounts SET revision_date = ? WHERE id = ?', at, accountId)
}

/** Deletes for good what has been in this account's trash for 30 days or more (SPEC "Trash"). Answers how many. */
export function deleteOldTrash(sql: SqlStorage, accountId: string, at = Date.now()): number {
  return sql.exec('DELETE FROM vaultkit_ciphers WHERE account_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ? RETURNING id',
    accountId, new Date(at - TRASH_MS).toISOString()).toArray().length
}
/** The same outside a change of the vault (an unlock, a login): clients sync only when the account's date moves. */
function tidy(sql: SqlStorage, accountId: string) {
  if (deleteOldTrash(sql, accountId)) sql.exec('UPDATE vaultkit_accounts SET revision_date = ? WHERE id = ?', now(), accountId)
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
 * session itself (an active account) is checked before the route. A write that stores encrypted data passes the `stamp`
 * the browser opened the vault with: another one means the master password or the key changed since (`relock`).
 */
export function forUser<T>(sql: SqlStorage, userId: number, run: (accountId: string) => T): T | 'no-vault' | 'disabled'
export function forUser<T>(sql: SqlStorage, userId: number, run: (accountId: string) => T, stamp: string): T | 'no-vault' | 'disabled' | 'relock'
export function forUser<T>(sql: SqlStorage, userId: number, run: (accountId: string) => T, stamp?: string): T | 'no-vault' | 'disabled' | 'relock' {
  const row = sql.exec<{ id: string; disabled_at: string | null; security_stamp: string }>('SELECT id, disabled_at, security_stamp FROM vaultkit_accounts WHERE user_id = ?', userId).toArray()[0]
  if (!row) return 'no-vault'
  if (row.disabled_at !== null) return 'disabled'
  return stamp !== undefined && stamp !== row.security_stamp ? 'relock' : run(row.id)
}

/** An account as its access token named it. */
export type Bearer = { id: string; stamp: string }
/**
 * Runs a client's write only while its token still counts: the Bearer check happened in an earlier call, and an item saved
 * after a key rotation under the old key could never be opened again.
 */
export function forBearer<T>(sql: SqlStorage, { id, stamp }: Bearer, run: (accountId: string) => T): T | 'signed-out' {
  return accountById(sql, id)?.security_stamp === stamp ? run(id) : 'signed-out'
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

/**
 * Counts one try to prove the master password of vault `id` (a web unlock, or an action that asks for it) and gives what the
 * check needs; `limited` after too many wrong ones. The caller checks the hash, then calls `proofPassed` or a change below.
 */
export function proofAttempt(storage: Storage, id: string): { limited: string } | Proof {
  const limited = storage.transactionSync(() => reserveAttemptKeys(storage.sql, [unlockKey(id)]))
  if (limited) return { limited: limited.error }
  return storage.sql.exec<Proof>('SELECT password_hash AS passwordHash, key, security_stamp AS stamp FROM vaultkit_accounts WHERE id = ?', id).one()
}
export const unlockAttempt = (storage: Storage, userId: number) => forUser(storage.sql, userId, id => proofAttempt(storage, id))

export function proofPassed(sql: SqlStorage, id: string) {
  clearAttemptKeys(sql, [unlockKey(id)])
  tidy(sql, id)
}
export const unlockPassed = (sql: SqlStorage, userId: number) => { forUser(sql, userId, id => proofPassed(sql, id)) }

/**
 * Replaces what the master password opens, in one statement that applies only while the row is still the one the current
 * password was checked against. False: something else changed it meanwhile, and nothing was written. Signs every app out.
 */
function replaceSecret(sql: SqlStorage, id: string, proof: Proof, next: NewSecret & { privateKey?: string; userKeyId?: string | null }, stamp: string): boolean {
  const rekeyed = next.privateKey !== undefined
  const changed = sql.exec(`UPDATE vaultkit_accounts SET password_hash = ?, key = ?, kdf = ?, kdf_iterations = ?, kdf_memory = ?, kdf_parallelism = ?,
      security_stamp = ?, revision_date = ?${rekeyed ? ', private_key = ?, user_key_id = ?' : ''}
    WHERE id = ? AND password_hash = ? AND key = ? AND security_stamp = ? AND disabled_at IS NULL RETURNING id`,
  next.passwordHash, next.key, next.kdf, next.kdfIterations, next.kdfMemory, next.kdfParallelism, stamp, now(), ...(rekeyed ? [next.privateKey!, next.userKeyId ?? null] : []),
  id, proof.passwordHash, proof.key, proof.stamp).toArray().length === 1
  if (changed) signOut(sql, id)
  return changed
}
/** Ends every app's session of an account whose stamp just changed, and forgets the tries of its master password. */
function signOut(sql: SqlStorage, id: string) {
  sql.exec('DELETE FROM vaultkit_refresh_tokens WHERE account_id = ?', id)
  clearAttemptKeys(sql, [unlockKey(id)])
}

/** A new master password or KDF under the same user key. Answers the new stamp, or null when nothing was changed. */
export function changeSecret(storage: Storage, id: string, proof: Proof, next: NewSecret): string | null {
  const stamp = crypto.randomUUID()
  return storage.transactionSync(() => replaceSecret(storage.sql, id, proof, next, stamp)) ? stamp : null
}

/** "Sign out everywhere": only the stamp changes. */
export function changeStamp(storage: Storage, id: string, proof: Proof): boolean {
  return storage.transactionSync(() => {
    const changed = storage.sql.exec('UPDATE vaultkit_accounts SET security_stamp = ?, revision_date = ? WHERE id = ? AND password_hash = ? AND security_stamp = ? RETURNING id',
      crypto.randomUUID(), now(), id, proof.passwordHash, proof.stamp).toArray().length === 1
    if (changed) signOut(storage.sql, id)
    return changed
  })
}

export type Rotation = NewSecret & {
  privateKey: string; publicKey: string; userKeyId: string | null
  ciphers: { id: string; folderId: string | null; data: string; known: KnownRevision | null }[]
  folders: { id: string; name: string }[]
}
/**
 * Replaces the user key: every item (the trash too) and folder arrives encrypted under the new one. All of them or nothing: what
 * is left out would stay under a key nobody has any more.
 */
export function rotateKeys(storage: Storage, id: string, proof: Proof, next: Rotation): 'ok' | 'changed' | 'incomplete' | 'stale' | 'public-key' {
  return storage.transactionSync(() => {
    const { sql } = storage
    const account = sql.exec<{ public_key: string }>('SELECT public_key FROM vaultkit_accounts WHERE id = ?', id).one()
    if (account.public_key !== next.publicKey) return 'public-key'
    const items = new Map(sql.exec<{ id: string; updated_at: string }>('SELECT id, updated_at FROM vaultkit_ciphers WHERE account_id = ?', id).toArray().map(row => [row.id, row.updated_at]))
    const folders = new Set(sql.exec<{ id: string }>('SELECT id FROM vaultkit_folders WHERE account_id = ?', id).toArray().map(row => row.id))
    const covers = (rows: { id: string }[], stored: { size: number; has: (id: string) => boolean }) =>
      rows.length === stored.size && new Set(rows.map(row => row.id)).size === stored.size && rows.every(row => stored.has(row.id))
    if (!covers(next.ciphers, items) || !covers(next.folders, folders)) return 'incomplete'
    if (next.ciphers.some(({ id: item, known }) => known && isStale(items.get(item)!, known))) return 'stale'
    if (!replaceSecret(sql, id, proof, next, crypto.randomUUID())) return 'changed'
    const at = after([...items.values()].reduce<string | undefined>((last, date) => last && last > date ? last : date, undefined))
    for (const { id: item, folderId, data } of next.ciphers) {
      sql.exec('UPDATE vaultkit_ciphers SET folder_id = ?, data = ?, updated_at = ? WHERE id = ? AND account_id = ?', folderId && folders.has(folderId) ? folderId : null, data, at, item, id)
    }
    for (const folder of next.folders) sql.exec('UPDATE vaultkit_folders SET name = ?, updated_at = ? WHERE id = ? AND account_id = ?', folder.name, at, folder.id, id)
    return 'ok'
  })
}

/** Deletes every item and folder, after the master password was checked. */
export function purge(storage: Storage, id: string, proof: Proof): boolean {
  return storage.transactionSync(() => {
    const { sql } = storage
    if (accountById(sql, id)?.security_stamp !== proof.stamp) return false
    sql.exec('DELETE FROM vaultkit_ciphers WHERE account_id = ?', id)
    sql.exec('DELETE FROM vaultkit_folders WHERE account_id = ?', id)
    clearAttemptKeys(sql, [unlockKey(id)])
    touch(sql, id)
    return true
  })
}

export function setName(sql: SqlStorage, id: string, name: string) {
  sql.exec('UPDATE vaultkit_accounts SET name = ?, revision_date = ? WHERE id = ?', name, now(), id)
}

/**
 * Stores a refresh token by its SHA-256 (hex), dropping the expired ones. False when the account changed since the login
 * read it (`stamp`): a login that was running with the old master password must not outlive its change.
 */
export function saveRefreshToken(sql: SqlStorage, tokenHash: string, accountId: string, expiresAt: number, stamp: string): boolean {
  if (accountById(sql, accountId)?.security_stamp !== stamp) return false
  tidy(sql, accountId)
  sql.exec('DELETE FROM vaultkit_refresh_tokens WHERE expires_at < ?', Date.now())
  sql.exec('INSERT INTO vaultkit_refresh_tokens (token_hash, account_id, expires_at) VALUES (?, ?, ?)', tokenHash, accountId, expiresAt)
  return true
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

export function vault(sql: SqlStorage, accountId: string): { ciphers: CipherRow[]; folders: FolderRow[]; stamp: string } {
  return {
    stamp: sql.exec<{ stamp: string }>('SELECT security_stamp AS stamp FROM vaultkit_accounts WHERE id = ?', accountId).one().stamp,
    ciphers: sql.exec<CipherRow>('SELECT id, folder_id, data, created_at, updated_at, deleted_at FROM vaultkit_ciphers WHERE account_id = ?', accountId).toArray(),
    folders: sql.exec<FolderRow>('SELECT id, name, created_at, updated_at FROM vaultkit_folders WHERE account_id = ?', accountId).toArray(),
  }
}

const ownsFolder = (sql: SqlStorage, accountId: string, folderId: string | null) =>
  folderId === null || sql.exec('SELECT 1 FROM vaultkit_folders WHERE id = ? AND account_id = ?', folderId, accountId).toArray().length !== 0

export function cipher(sql: SqlStorage, accountId: string, id: string): CipherRow | null {
  return sql.exec<CipherRow>('SELECT id, folder_id, data, created_at, updated_at, deleted_at FROM vaultkit_ciphers WHERE id = ? AND account_id = ?', id, accountId).toArray()[0] ?? null
}

const isStale = (updatedAt: string, known: KnownRevision) => Math.abs(Date.parse(updatedAt) - known.date) > (known.exact ? 0 : 1000)
const count = (sql: SqlStorage, table: 'vaultkit_ciphers' | 'vaultkit_folders', accountId: string) =>
  sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE account_id = ?`, accountId).one().n

/** Adds folders and items in one transaction: all of them, or nothing when the account would hold too many. */
export function importVault(storage: Storage, accountId: string, input: ImportInput): { folders: number; ciphers: number } | 'full' {
  return storage.transactionSync(() => {
    const { sql } = storage
    if (count(sql, 'vaultkit_ciphers', accountId) + input.ciphers.length > MAX_ITEMS || count(sql, 'vaultkit_folders', accountId) + input.folders.length > MAX_FOLDERS) return 'full'
    const at = now()
    const owned = new Set(sql.exec<{ id: string }>('SELECT id FROM vaultkit_folders WHERE account_id = ?', accountId).toArray().map(row => row.id))
    const made = input.folders.map(name => {
      const id = crypto.randomUUID()
      sql.exec('INSERT INTO vaultkit_folders (id, account_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', id, accountId, name, at, at)
      return id
    })
    for (const { folder, folderId, data } of input.ciphers) {
      const target = folder !== null ? made[folder] ?? null : folderId !== null && owned.has(folderId) ? folderId : null
      sql.exec('INSERT INTO vaultkit_ciphers (id, account_id, folder_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', crypto.randomUUID(), accountId, target, data, at, at)
    }
    touch(sql, accountId, at)
    return { folders: made.length, ciphers: input.ciphers.length }
  })
}

/** Now, or just after `previous`: two changes of an item never share a revision date, which tells them apart. */
const after = (previous: string | undefined) => new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString()

/**
 * Creates a cipher when `id` is null, otherwise replaces one the account owns. `data` is the client's JSON, stored
 * as is. A folder of another account is dropped (the item lands in "No folder"), as Bitwarden does. With `known`, an item
 * that changed since then is left alone (`stale`). `full`: the account holds as many items as it may.
 */
export function saveCipher(sql: SqlStorage, accountId: string, id: string | null, folderId: string | null, data: string, known: KnownRevision | null = null): CipherRow | 'stale' | 'full' | null {
  if (id === null && count(sql, 'vaultkit_ciphers', accountId) >= MAX_ITEMS) return 'full'
  const folder = ownsFolder(sql, accountId, folderId) ? folderId : null
  const current = id === null ? null : cipher(sql, accountId, id)
  if (current && known && isStale(current.updated_at, known)) return 'stale'
  const at = after(current?.updated_at)
  const row = id === null
    ? sql.exec<CipherRow>(`INSERT INTO vaultkit_ciphers (id, account_id, folder_id, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, crypto.randomUUID(), accountId, folder, data, at, at).toArray()[0]
    : sql.exec<CipherRow>(`UPDATE vaultkit_ciphers SET folder_id = ?, data = ?, updated_at = ? WHERE id = ? AND account_id = ?
        RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, folder, data, at, id, accountId).toArray()[0]
  if (row) touch(sql, accountId, at)
  return row ?? null
}

/** Changes only the folder or the favourite mark (what is given), as clients do without the item's content. */
export function setPartial(sql: SqlStorage, accountId: string, id: string, change: { folderId?: string | null; favorite?: boolean }): CipherRow | null {
  const current = cipher(sql, accountId, id)
  if (!current) return null
  const folder = change.folderId === undefined ? current.folder_id : ownsFolder(sql, accountId, change.folderId) ? change.folderId : null
  const data = change.favorite === undefined ? current.data : JSON.stringify({ ...JSON.parse(current.data) as object, favorite: change.favorite })
  return saveCipher(sql, accountId, id, folder, data) as CipherRow
}

export type Bulk = { move: string | null } | 'trash' | 'restore' | 'delete'
/** One change of many items at once; ids the account does not own are ignored. Null: the folder is not the account's. */
export function bulk(storage: Storage, accountId: string, ids: string[], change: Bulk): CipherRow[] | null {
  return storage.transactionSync(() => {
    const { sql } = storage
    if (typeof change === 'object' && !ownsFolder(sql, accountId, change.move)) return null
    const mine = 'account_id = ? AND id IN (SELECT value FROM json_each(?))'
    const list = JSON.stringify(ids)
    const last = sql.exec<{ last: string | null }>(`SELECT max(updated_at) AS last FROM vaultkit_ciphers WHERE ${mine}`, accountId, list).one().last
    if (last === null) return []
    const at = after(last)
    if (change === 'delete') sql.exec(`DELETE FROM vaultkit_ciphers WHERE ${mine}`, accountId, list)
    else if (change === 'trash') sql.exec(`UPDATE vaultkit_ciphers SET deleted_at = ?, updated_at = ? WHERE ${mine} AND deleted_at IS NULL`, at, at, accountId, list)
    else if (change === 'restore') sql.exec(`UPDATE vaultkit_ciphers SET deleted_at = NULL, updated_at = ? WHERE ${mine} AND deleted_at IS NOT NULL`, at, accountId, list)
    else sql.exec(`UPDATE vaultkit_ciphers SET folder_id = ?, updated_at = ? WHERE ${mine}`, change.move, at, accountId, list)
    touch(sql, accountId, at)
    return change === 'restore' ? sql.exec<CipherRow>(`SELECT id, folder_id, data, created_at, updated_at, deleted_at FROM vaultkit_ciphers WHERE ${mine}`, accountId, list).toArray() : []
  })
}

/** Moves a cipher to the trash, or back out of it. One that is in the trash already keeps its date. */
export function setTrashed(sql: SqlStorage, accountId: string, id: string, trashed: boolean): CipherRow | null {
  const current = cipher(sql, accountId, id)
  if (!current) return null
  const at = after(current.updated_at)
  const row = sql.exec<CipherRow>(`UPDATE vaultkit_ciphers SET deleted_at = ?, updated_at = ? WHERE id = ? AND account_id = ?
    RETURNING id, folder_id, data, created_at, updated_at, deleted_at`, trashed ? current.deleted_at ?? at : null, at, id, accountId).one()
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

export function saveFolder(sql: SqlStorage, accountId: string, id: string | null, name: string): FolderRow | 'full' | null {
  if (id === null && count(sql, 'vaultkit_folders', accountId) >= MAX_FOLDERS) return 'full'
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
