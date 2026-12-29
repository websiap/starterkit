// SQL of the Cloudflare core. Runs only inside the Durable Object. Every function is synchronous, so a check and the
// write that depends on it never have an await between them.
import type { AuthError } from '@/features/auth/contract'
import { administrator, clearAttemptKeys, NO_PASSWORD, reserveAttemptKeys, sessionHash, verifyPassword } from '@/features/auth/server'
import type { Account, AccountSummary, Activity, ActivityKind, ActivityPage, ExportTokenRow, FoundAccount, Overview, Perm, SyncStatus, Token, Zone } from './contract'
import { EXPORT_NEEDS_PASSWORD } from './contract'
import { openToken, type Sealed } from './crypto'
import type { Scan, ZoneRow } from './discover'
import { encryptPortableTokens } from './portable'

export const MIGRATION = `CREATE TABLE cf_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
    ciphertext TEXT NOT NULL,
    iv TEXT NOT NULL,
    last4 TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ok' CHECK(status IN ('ok', 'invalid')),
    legacy INTEGER NOT NULL DEFAULT 0,
    verified_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE cf_accounts (
    account_id TEXT PRIMARY KEY,
    token_id INTEGER NOT NULL REFERENCES cf_tokens(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    perms TEXT NOT NULL DEFAULT '[]',
    synced_at TEXT,
    sync_status TEXT NOT NULL DEFAULT 'never' CHECK(sync_status IN ('never', 'ok', 'partial', 'error')),
    sync_error TEXT,
    queued INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX cf_accounts_token ON cf_accounts(token_id);
  CREATE TABLE cf_zones (
    zone_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX cf_zones_account ON cf_zones(account_id, name);
  CREATE TABLE cf_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    account_id TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('token', 'dns', 'tunnel')),
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    before TEXT,
    after TEXT
  );
  CREATE INDEX cf_activity_at ON cf_activity(at);`

const now = () => new Date().toISOString()
const parsePerms = (text: string): Perm[] => { try { return JSON.parse(text) as Perm[] } catch { return [] } }

type AccountRow = { account_id: string; token_id: number; name: string; perms: string; synced_at: string | null; sync_status: SyncStatus; sync_error: string | null; queued: number; zones: number }
const account = (r: AccountRow): Account => ({ account_id: r.account_id, name: r.name, perms: parsePerms(r.perms), synced_at: r.synced_at, sync_status: r.sync_status, sync_error: r.sync_error, queued: !!r.queued, zones: r.zones })

// ---- Tokens and accounts ----

export function listTokens(sql: SqlStorage): Token[] {
  const accounts = sql.exec<AccountRow>(`SELECT a.*, (SELECT count(*) FROM cf_zones z WHERE z.account_id = a.account_id) AS zones
    FROM cf_accounts a ORDER BY a.name COLLATE NOCASE`).toArray()
  return sql.exec<{ id: number; label: string; last4: string; status: 'ok' | 'invalid'; legacy: number; verified_at: string }>(
    'SELECT id, label, last4, status, legacy, verified_at FROM cf_tokens ORDER BY label COLLATE NOCASE, id').toArray()
    .map((t) => ({ id: t.id, label: t.label, last4: t.last4, status: t.status, legacy: !!t.legacy, verified_at: t.verified_at, accounts: accounts.filter((a) => a.token_id === t.id).map(account) }))
}

const getToken = (sql: SqlStorage, id: number) => listTokens(sql).find((t) => t.id === id) ?? null

/** The sealed token of an account, for a Cloudflare call. Null for an unknown account. */
export function sealedFor(sql: SqlStorage, accountId: string): (Sealed & { token_id: number; status: string }) | null {
  return sql.exec<Sealed & { token_id: number; status: string }>(
    'SELECT t.id AS token_id, t.ciphertext, t.iv, t.status FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id WHERE a.account_id = ?', accountId).toArray()[0] ?? null
}

/** Which of `ids` belong to another token than `except`, with that token's label. */
function takenBy(sql: SqlStorage, ids: string[], except: number | null): Map<string, string> {
  const rows = sql.exec<{ account_id: string; token_id: number; label: string }>(
    `SELECT a.account_id, a.token_id, t.label FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id`).toArray()
  return new Map(rows.filter((r) => ids.includes(r.account_id) && r.token_id !== except).map((r) => [r.account_id, r.label]))
}

function writeScan(sql: SqlStorage, scan: Scan) {
  sql.exec('UPDATE cf_accounts SET name = ?, perms = ? WHERE account_id = ?', scan.name, JSON.stringify(scan.perms), scan.account_id)
  writeZones(sql, scan.account_id, scan.zones)
}

/**
 * Makes an account's zones match `zones`. Rows are updated in place, never replaced: product snapshots reference
 * cf_zones with ON DELETE CASCADE, so only a zone gone from Cloudflare takes its records with it.
 */
export function writeZones(sql: SqlStorage, accountId: string, zones: ZoneRow[]) {
  const keep = new Set(zones.map((z) => z.zone_id))
  for (const { zone_id } of sql.exec<{ zone_id: string }>('SELECT zone_id FROM cf_zones WHERE account_id = ?', accountId).toArray()) {
    if (!keep.has(zone_id)) sql.exec('DELETE FROM cf_zones WHERE zone_id = ?', zone_id)
  }
  for (const z of zones) sql.exec(`INSERT INTO cf_zones (zone_id, account_id, name, status, plan) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(zone_id) DO UPDATE SET account_id = excluded.account_id, name = excluded.name, status = excluded.status, plan = excluded.plan`,
  z.zone_id, accountId, z.name, z.status, z.plan)
}

/** An account's zones in the snapshot, by name. */
export function accountZones(sql: SqlStorage, accountId: string): ZoneRow[] {
  return sql.exec<ZoneRow>('SELECT zone_id, name, status, plan FROM cf_zones WHERE account_id = ? ORDER BY name', accountId).toArray()
}

const found = (scans: Scan[], taken: Map<string, string>): FoundAccount[] =>
  scans.map((s) => ({ account_id: s.account_id, name: s.name, perms: s.perms, taken_by: taken.get(s.account_id) ?? null }))

export type AddResult = { ok: true; token: Token; skipped: FoundAccount[] } | { ok: false; status: 409 | 422; error: string }

/**
 * Stores a new token with the accounts no other token holds yet, queued for a first sync. Refuses a token that reaches
 * no account, or only accounts another token already holds.
 */
export function insertToken(sql: SqlStorage, label: string, last4: string, sealed: Sealed, scans: Scan[], legacy: boolean): AddResult {
  if (!scans.length) return { ok: false, status: 422, error: 'Token ini berfungsi, tetapi tidak menjangkau akun atau domain mana pun.' }
  const taken = takenBy(sql, scans.map((s) => s.account_id), null)
  const fresh = scans.filter((s) => !taken.has(s.account_id))
  if (!fresh.length) return { ok: false, status: 409, error: `Semua akun token ini sudah terhubung lewat token lain (${[...new Set(taken.values())].join(', ')}). Pakai "Ganti token" di sana.` }
  if (legacy) label = uniqueLabel(sql, label)
  const at = now()
  const id = sql.exec<{ id: number }>('INSERT INTO cf_tokens (label, ciphertext, iv, last4, legacy, verified_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    label, sealed.ciphertext, sealed.iv, last4, legacy ? 1 : 0, at).one().id
  for (const s of fresh) {
    sql.exec('INSERT INTO cf_accounts (account_id, token_id, name, queued) VALUES (?, ?, ?, 1)', s.account_id, id, s.name)
    writeScan(sql, s)
  }
  logActivity(sql, { kind: 'token', action: legacy ? 'Impor token' : 'Tambah token', target: label, after: `••••${last4} · ${fresh.map((s) => s.name).join(', ')}` })
  return { ok: true, token: getToken(sql, id)!, skipped: found(scans, taken).filter((f) => f.taken_by) }
}

export type ReplaceResult = AddResult | { ok: false; status: 404; error: string }

/** Swaps a token's value. The new one must reach every account the old one holds; accounts it adds are taken too. */
export function replaceToken(sql: SqlStorage, id: number, last4: string, sealed: Sealed, scans: Scan[]): ReplaceResult {
  const old = getToken(sql, id)
  if (!old) return { ok: false, status: 404, error: 'Token tidak ditemukan.' }
  const reached = new Set(scans.map((s) => s.account_id))
  const missing = old.accounts.filter((a) => !reached.has(a.account_id))
  if (missing.length) return { ok: false, status: 422, error: `Token baru tidak menjangkau ${missing.map((a) => a.name).join(', ')}. Buat token dengan cakupan akun yang sama.` }
  const taken = takenBy(sql, scans.map((s) => s.account_id), id)
  sql.exec('UPDATE cf_tokens SET ciphertext = ?, iv = ?, last4 = ?, status = ?, legacy = 0, verified_at = ? WHERE id = ?', sealed.ciphertext, sealed.iv, last4, 'ok', now(), id)
  for (const s of scans.filter((s) => !taken.has(s.account_id))) {
    sql.exec(`INSERT INTO cf_accounts (account_id, token_id, name, queued) VALUES (?, ?, ?, 1)
      ON CONFLICT(account_id) DO UPDATE SET queued = 1, sync_error = NULL, sync_progress = NULL`, s.account_id, id, s.name)
    writeScan(sql, s)
  }
  logActivity(sql, { kind: 'token', action: 'Ganti token', target: old.label, before: `••••${old.last4}`, after: `••••${last4}` })
  return { ok: true, token: getToken(sql, id)!, skipped: found(scans, taken).filter((f) => f.taken_by) }
}

const wrongPassword: AuthError = { error: 'Kata sandi salah.', status: 400 }

/**
 * Checks the signed-in admin's password again, as the backup does: wrong ones count against `cf-export:<userId>` with
 * the login limits, a right one clears the count. An account without a password (Google) is refused and told how to
 * get one, so the export is never open to a session alone. Null when the password is right.
 */
async function confirmPassword(storage: DurableObjectStorage, pepper: string, token: string | null, password: unknown): Promise<AuthError | null> {
  const hash = await sessionHash(token)
  const reserved = storage.transactionSync(() => {
    const user = administrator(storage.sql, hash)
    if ('error' in user) return user
    if (user.password_hash === NO_PASSWORD) return { error: EXPORT_NEEDS_PASSWORD, status: 403 }
    return reserveAttemptKeys(storage.sql, [`cf-export:${user.id}`]) ?? { user }
  })
  if ('error' in reserved) return reserved
  const { user } = reserved
  if (typeof password !== 'string' || password.length > 128 || !(await verifyPassword(password, user.password_hash, pepper)).ok) return wrongPassword
  return storage.transactionSync(() => {
    const current = administrator(storage.sql, hash)
    if ('error' in current) return current
    if (current.id !== user.id || current.password_hash !== user.password_hash) return wrongPassword
    clearAttemptKeys(storage.sql, [`cf-export:${user.id}`])
    return null
  })
}

/**
 * Re-encrypts every stored token inside the Durable Object under an admin-chosen passphrase (`cfm1:...`) for
 * copy/paste TSV migration, after the admin gave their own password again. Plaintext tokens and `CF_TOKEN_KEY` ciphertexts never leave the Durable Object.
 */
export async function exportTokens(storage: DurableObjectStorage, env: Cloudflare.Env, token: string | null, password: unknown, passphrase: string): Promise<{ rows: ExportTokenRow[] } | AuthError> {
  const refused = await confirmPassword(storage, env.AUTH_PEPPER, token, password)
  if (refused) return refused
  const { sql } = storage
  const tokens = sql.exec<{ id: number; label: string; ciphertext: string; iv: string; last4: string; status: 'ok' | 'invalid' }>(
    'SELECT id, label, ciphertext, iv, last4, status FROM cf_tokens ORDER BY label COLLATE NOCASE, id').toArray()
  const accounts = sql.exec<{ token_id: number; name: string }>('SELECT token_id, name FROM cf_accounts ORDER BY name COLLATE NOCASE').toArray()
  if (!tokens.length) return { rows: [] }
  const plain: string[] = []
  for (const t of tokens) plain.push(await openToken(env, { ciphertext: t.ciphertext, iv: t.iv }))
  const portable = await encryptPortableTokens(passphrase, plain)
  logActivity(sql, { kind: 'token', action: 'Ekspor token', target: `${tokens.length} token`, after: 'format terenkripsi cfm1' })
  return { rows: tokens.map((t, i) => ({
    label: t.label,
    last4: t.last4,
    accounts: accounts.filter((a) => a.token_id === t.id).map((a) => a.name),
    status: t.status,
    token: portable[i]!,
  })) }
}

/** Deletes a token, its accounts, and their snapshots (ON DELETE CASCADE). Cloudflare is not touched. */
export function deleteToken(sql: SqlStorage, id: number): boolean {
  const old = getToken(sql, id)
  if (!old) return false
  sql.exec('DELETE FROM cf_tokens WHERE id = ?', id)
  logActivity(sql, { kind: 'token', action: 'Hapus token', target: old.label, before: `••••${old.last4} · ${old.accounts.map((a) => a.name).join(', ')}` })
  return true
}

/** An imported label that no token uses yet: "Toko", then "Toko (2)". */
function uniqueLabel(sql: SqlStorage, name: string) {
  const used = (label: string) => sql.exec('SELECT 1 FROM cf_tokens WHERE label = ?', label).toArray().length > 0
  let label = name.slice(0, 80)
  for (let i = 2; used(label); i++) label = `${name.slice(0, 74)} (${i})`
  return label
}

// ---- Sync queue ----

export const MIGRATION_PROGRESS = `ALTER TABLE cf_accounts ADD COLUMN sync_progress TEXT;`

/** How far a queued account's sync got: null before its scan, then the steps done and the problems met. */
export type Progress = { done: string[]; problems: string[] }

/**
 * Queues one account (or every account of a working token). An account already queued keeps its progress. Returns how
 * many are queued now.
 */
export function queueAccounts(sql: SqlStorage, accountId: string | null): number {
  sql.exec(`UPDATE cf_accounts SET queued = 1, sync_progress = CASE WHEN queued = 1 THEN sync_progress ELSE NULL END
    WHERE token_id IN (SELECT id FROM cf_tokens WHERE status = 'ok')${accountId ? ' AND account_id = ?' : ''}`, ...(accountId ? [accountId] : []))
  return queuedCount(sql)
}

export const queuedCount = (sql: SqlStorage) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM cf_accounts WHERE queued = 1').one().n

export type Queued = Sealed & { account_id: string; name: string; token_id: number; perms: Perm[]; progress: Progress | null; zones: number }

/** Queued accounts of working tokens, never-synced and oldest first. */
export function takeQueued(sql: SqlStorage): Queued[] {
  return sql.exec<Sealed & { account_id: string; name: string; token_id: number; perms: string; sync_progress: string | null; zones: number }>(
    `SELECT a.account_id, a.name, a.token_id, a.perms, a.sync_progress, t.ciphertext, t.iv,
       (SELECT count(*) FROM cf_zones z WHERE z.account_id = a.account_id) AS zones
     FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id
     WHERE a.queued = 1 AND t.status = 'ok' ORDER BY a.synced_at IS NOT NULL, a.synced_at, a.name COLLATE NOCASE`).toArray()
    .map(({ sync_progress, perms, ...r }) => ({ ...r, perms: parsePerms(perms), progress: sync_progress ? JSON.parse(sync_progress) as Progress : null }))
}

const exists = (sql: SqlStorage, accountId: string) => sql.exec('SELECT 1 FROM cf_accounts WHERE account_id = ? AND queued = 1', accountId).toArray().length > 0
const readProgress = (sql: SqlStorage, accountId: string): Progress | null => {
  const text = sql.exec<{ p: string | null }>('SELECT sync_progress AS p FROM cf_accounts WHERE account_id = ?', accountId).toArray()[0]?.p
  return text ? JSON.parse(text) as Progress : null
}

/** The scan step finished: new zones and permissions, and the products skipped for lack of permission. */
export function startAccount(sql: SqlStorage, scan: Scan, problems: string[]) {
  if (!exists(sql, scan.account_id)) return // deleted or no longer queued meanwhile
  writeScan(sql, scan)
  sql.exec('UPDATE cf_accounts SET sync_progress = ? WHERE account_id = ?', JSON.stringify({ done: [], problems } satisfies Progress), scan.account_id)
}

/** A product step finished: its writer replaces that part of the snapshot, in the same transaction as the progress. */
export function stepDone(sql: SqlStorage, accountId: string, key: string, writer: ((sql: SqlStorage) => void) | null, problem: string | null) {
  const progress = exists(sql, accountId) ? readProgress(sql, accountId) : null
  if (!progress) return
  writer?.(sql)
  progress.done.push(key)
  if (problem) progress.problems.push(problem)
  sql.exec('UPDATE cf_accounts SET sync_progress = ? WHERE account_id = ?', JSON.stringify(progress), accountId)
}

/** Ends an account's sync. With `error`, the scan failed; otherwise the status follows the problems met. */
export function finishAccount(sql: SqlStorage, accountId: string, error: string | null = null) {
  if (!exists(sql, accountId)) return
  const problems = readProgress(sql, accountId)?.problems ?? []
  const status: SyncStatus = error ? 'error' : problems.length ? 'partial' : 'ok'
  sql.exec('UPDATE cf_accounts SET synced_at = ?, sync_status = ?, sync_error = ?, queued = 0, sync_progress = NULL WHERE account_id = ?',
    now(), status, error ?? (problems.join('; ') || null), accountId)
}

/** Cloudflare refused the token: stop syncing its accounts until it is replaced. */
export function refuseToken(sql: SqlStorage, tokenId: number, error: string) {
  sql.exec(`UPDATE cf_tokens SET status = 'invalid' WHERE id = ?`, tokenId)
  sql.exec(`UPDATE cf_accounts SET queued = 0, sync_progress = NULL, sync_status = 'error', sync_error = ?, synced_at = ? WHERE token_id = ?`, error, now(), tokenId)
}

// ---- Overview ----

export function zones(sql: SqlStorage): Zone[] {
  return sql.exec<Zone>(`SELECT z.zone_id, z.account_id, a.name AS account_name, z.name, z.status, z.plan
    FROM cf_zones z JOIN cf_accounts a ON a.account_id = z.account_id ORDER BY z.name`).toArray()
}

export function problems(sql: SqlStorage) {
  return sql.exec<{ account_id: string; name: string; token_id: number; status: SyncStatus | 'invalid'; error: string | null }>(
    `SELECT a.account_id, a.name, a.token_id, CASE WHEN t.status = 'invalid' THEN 'invalid' ELSE a.sync_status END AS status, a.sync_error AS error
     FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id
     WHERE t.status = 'invalid' OR a.sync_status IN ('error', 'partial') ORDER BY a.name COLLATE NOCASE`).toArray()
}

export function counts(sql: SqlStorage) {
  return sql.exec<{ accounts: number; tokens: number; last_sync: string | null; queued: number }>(
    `SELECT (SELECT count(*) FROM cf_accounts) AS accounts, (SELECT count(*) FROM cf_tokens) AS tokens,
       (SELECT max(synced_at) FROM cf_accounts) AS last_sync, (SELECT count(*) FROM cf_accounts WHERE queued = 1) AS queued`).one()
}

export function accountList(sql: SqlStorage): AccountSummary[] {
  return sql.exec<AccountSummary>(`SELECT a.account_id, a.name, t.label
    FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id ORDER BY a.name COLLATE NOCASE`).toArray()
}

export function overview(sql: SqlStorage, alarmAt: number | null): Overview {
  return { ...counts(sql), accountList: accountList(sql), zones: zones(sql), problems: problems(sql), next_sync: alarmAt === null ? null : new Date(alarmAt).toISOString() }
}

// ---- Activity ----

export const ACTIVITY_DAYS = 90

export function logActivity(sql: SqlStorage, entry: { account_id?: string | null; kind: ActivityKind; action: string; target: string; before?: string | null; after?: string | null }) {
  sql.exec('INSERT INTO cf_activity (account_id, kind, action, target, before, after) VALUES (?, ?, ?, ?, ?, ?)',
    entry.account_id ?? null, entry.kind, entry.action, entry.target, entry.before ?? null, entry.after ?? null)
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`

export function listActivity(sql: SqlStorage, filter: { kind?: ActivityKind; account?: string; q?: string; before?: number }, size = 50): ActivityPage {
  const where: string[] = [], args: (string | number)[] = []
  if (filter.kind) { where.push('l.kind = ?'); args.push(filter.kind) }
  if (filter.account) { where.push('l.account_id = ?'); args.push(filter.account) }
  const q = filter.q?.trim().toLowerCase()
  if (q) {
    const pattern = like(q)
    where.push(`(lower(l.action) LIKE ? ESCAPE '\\' OR lower(l.target) LIKE ? ESCAPE '\\' OR lower(coalesce(l.before, '')) LIKE ? ESCAPE '\\' OR lower(coalesce(l.after, '')) LIKE ? ESCAPE '\\' OR lower(coalesce(a.name, '')) LIKE ? ESCAPE '\\')`)
    args.push(pattern, pattern, pattern, pattern, pattern)
  }
  if (filter.before) { where.push('l.id < ?'); args.push(filter.before) }
  const items = sql.exec<Activity>(`SELECT l.*, a.name AS account_name FROM cf_activity l LEFT JOIN cf_accounts a ON a.account_id = l.account_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY l.id DESC LIMIT ?`, ...args, size + 1).toArray()
  return { items: items.slice(0, size), next: items.length > size ? items[size - 1]!.id : null }
}

export function purgeActivity(sql: SqlStorage, days = ACTIVITY_DAYS) {
  sql.exec('DELETE FROM cf_activity WHERE at < ?', new Date(Date.now() - days * 86_400_000).toISOString())
}
