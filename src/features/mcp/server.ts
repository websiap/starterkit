// Runs inside the Db Durable Object. Delegated MCP access: grants, opaque tokens, and the checks made each time a
// token is used (docs/mcp/SPEC.md 4.3 and 7.3). Nothing here pushes into auth or settings: a changed password, role,
// URL or client list is noticed by comparing fingerprints when a token is used.
import type { AuthError } from '@/features/auth/contract'
import { activeAccount, administrator, sessionHash } from '@/features/auth/server'
import { getSetting } from '@/features/settings/read'
import { presetByClientId } from './clients'
import { codingAgentsAllowed, mcpAllows, oauthClientAllowed, runtimeOf, type McpRuntime } from './config'
import { parseScopes, type ManualTokenDays, type McpAuthResult, type McpConnection, type McpScope } from './contract'
import { rateWindowsOf } from './limits'
import { configFingerprint, newToken, sha256Hex, tokenHash, userFingerprint } from './tokens'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
export const ACCESS_TTL = 15 * MINUTE
export const REFRESH_IDLE = 7 * DAY
/** An OAuth grant's. A manual token has the lifetime its user chose (`MANUAL_TOKEN_DAYS`). */
export const GRANT_LIFETIME = 30 * DAY
export const MAX_GRANTS_PER_USER = 10
/** Spent refresh hashes kept per grant until it expires; reaching the cap ends the grant (the client reconnects). */
export const MAX_SPENT_REFRESH = 2_000
export const CALLS_PER_MINUTE = 60
/** A revoked grant's row stays this long, then is pruned. */
const REVOKED_KEEP = DAY
const PRUNE_BATCH = 100
const MANUAL_CLIENT = 'mcp-manual'
const grantClientAllowed = (config: McpRuntime, id: string) => id === MANUAL_CLIENT ? codingAgentsAllowed(config) : oauthClientAllowed(config, id)

type GrantRow = {
  id: number; user_id: number; client_id: string; resource: string; scopes: string; config_fp: string; user_fp: string
  created_at: number; idle_expires_at: number; expires_at: number; revoked_at: number | null; last_refreshed_at: number
}

/** The live configuration, or null while MCP is off or unusable (fails closed). */
export const runtime = (sql: SqlStorage): McpRuntime | null =>
  runtimeOf({ enabled: getSetting(sql, 'mcp.enabled'), baseUrl: getSetting(sql, 'mcp.baseUrl'), allowedClients: getSetting(sql, 'mcp.allowedClients'), access: getSetting(sql, 'mcp.access') === 'admin' ? 'admin' : 'user' })

const GRANT_COLUMNS = 'g.id, g.user_id, g.client_id, g.resource, g.scopes, g.config_fp, g.user_fp, g.created_at, g.idle_expires_at, g.expires_at, g.revoked_at, g.last_refreshed_at'
const iso = (ms: number) => new Date(ms).toISOString()

const invalid = { ok: false, reason: 'invalid_token' } as const

/**
 * The delegated user behind an access token, or why not. Writes nothing (a read RPC, so it never waits for a backup);
 * it only counts the call in the in-memory per-user window. Hashing and fingerprints are awaited around the
 * synchronous lookups; a revocation that lands in between takes effect on the next call, as for browser sessions.
 */
export async function authenticate(sql: SqlStorage, state: DurableObjectState, token: unknown, now = Date.now()): Promise<McpAuthResult> {
  const config = runtime(sql)
  if (!config) return { ok: false, reason: 'disabled' }
  const hash = await tokenHash(token, 'at')
  if (!hash) return invalid
  const row = sql.exec<GrantRow & { token_expires_at: number }>(`SELECT ${GRANT_COLUMNS}, t.expires_at AS token_expires_at
    FROM mcp_access_tokens t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.token_hash = ?`, hash).toArray()[0]
  if (!row || row.token_expires_at <= now || row.revoked_at !== null || row.expires_at <= now || row.idle_expires_at <= now) return invalid
  if (row.resource !== config.resource || !grantClientAllowed(config, row.client_id)) return invalid
  const account = activeAccount(sql, row.user_id)
  const scopes = parseScopes(row.scopes)
  if (!account || account.user.must_change_password || !scopes || !mcpAllows(config, account.user.role)) return invalid
  const [configFp, userFp] = await Promise.all([configFingerprint(config.binding), userFingerprint(account.passwordHash, account.user.role)])
  if (row.config_fp !== configFp || row.user_fp !== userFp) return invalid
  const wait = rateWindowsOf(state).hit(`user:${row.user_id}`, CALLS_PER_MINUTE, MINUTE, now)
  if (wait !== null) return { ok: false, reason: 'rate_limited', retryAfter: wait }
  return { ok: true, user: account.user, grantId: row.id, scopes }
}

type AccessIssued = { grantId: number; accessToken: string; scopes: McpScope[]; /** Seconds the access token lives. */ expiresIn: number }
export type Issued = AccessIssued & { refreshToken: string }
export type IssueError = { error: 'unavailable' | 'too_many_grants' }
export type RefreshError = { error: 'invalid_grant' }

/** Deletes expired grants, long-revoked grants (their tokens go with them), expired access tokens, consents and codes, a bounded batch each. */
export function prune(sql: SqlStorage, now: number) {
  sql.exec('DELETE FROM mcp_consents WHERE nonce_hash IN (SELECT nonce_hash FROM mcp_consents WHERE expires_at <= ? LIMIT ?)', now, PRUNE_BATCH)
  sql.exec('DELETE FROM mcp_codes WHERE code_hash IN (SELECT code_hash FROM mcp_codes WHERE expires_at <= ? LIMIT ?)', now, PRUNE_BATCH)
  sql.exec('DELETE FROM mcp_grants WHERE id IN (SELECT id FROM mcp_grants WHERE expires_at <= ? OR revoked_at <= ? LIMIT ?)', now, now - REVOKED_KEEP, PRUNE_BATCH)
  sql.exec('DELETE FROM mcp_access_tokens WHERE token_hash IN (SELECT token_hash FROM mcp_access_tokens WHERE expires_at <= ? LIMIT ?)', now, PRUNE_BATCH)
}

export const revoke = (sql: SqlStorage, grantId: number, now: number) =>
  sql.exec('UPDATE mcp_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', now, grantId)

/**
 * Starts a grant for `userId` with `clientId` and `scopes`, and returns its first tokens. Run it inside a write RPC
 * method. The caller (the OAuth code exchange) has already checked consent, PKCE and the redirect. The grant is bound
 * to the configuration and the account as they are now; if either changes while the hashes are computed, the stale
 * fingerprint makes the grant unusable, never more permissive. Row caps are checked in the inserting transaction.
 */
export async function issueGrant(storage: Storage, input: { userId: number; clientId: string; scopes: McpScope[] }, now = Date.now()): Promise<Issued | IssueError> {
  if (input.clientId === MANUAL_CLIENT) return { error: 'unavailable' }
  const refreshToken = newToken('rt')
  const issued = await mintGrant(storage, input, refreshToken, now)
  return 'error' in issued ? issued : { ...issued, refreshToken }
}

/** A browser user creates a non-refreshable token with the same grant checks. The route validated `input` (contract.ts). */
export async function createManualToken(storage: Storage, userId: number, input: { scopes: McpScope[]; days: ManualTokenDays; name: string }, now = Date.now()) {
  const lifetime = input.days * DAY
  const issued = await mintGrant(storage, { userId, scopes: input.scopes, clientId: MANUAL_CLIENT, name: input.name, lifetime }, null, now)
  return 'error' in issued ? issued : { token: issued.accessToken, expires_at: iso(now + lifetime) }
}

async function mintGrant(storage: Storage, input: { userId: number; clientId: string; scopes: McpScope[]; name?: string; lifetime?: number }, refreshToken: string | null, now: number): Promise<AccessIssued | IssueError> {
  const { sql } = storage
  const config = runtime(sql)
  const account = activeAccount(sql, input.userId)
  if (!config || !account || account.user.must_change_password || !mcpAllows(config, account.user.role) || input.scopes.length === 0
    || !grantClientAllowed(config, input.clientId)) return { error: 'unavailable' }
  const accessToken = newToken('at')
  const [configFp, userFp, accessHash, refreshHash] = await Promise.all([
    configFingerprint(config.binding), userFingerprint(account.passwordHash, account.user.role), sha256Hex(accessToken), refreshToken === null ? null : sha256Hex(refreshToken),
  ])
  return storage.transactionSync(() => {
    prune(sql, now)
    const active = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mcp_grants WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?', input.userId, now).one().n
    if (active >= MAX_GRANTS_PER_USER) return { error: 'too_many_grants' as const }
    // Without a refresh token nothing renews the grant: its token lives as long as the grant, with no idle end before.
    const until = now + (input.lifetime ?? GRANT_LIFETIME)
    const idle = refreshToken === null ? until : now + REFRESH_IDLE
    const accessUntil = refreshToken === null ? until : now + ACCESS_TTL
    const grantId = sql.exec<{ id: number }>(`INSERT INTO mcp_grants (user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, last_refreshed_at, name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      input.userId, input.clientId, config.resource, input.scopes.join(' '), configFp, userFp, now, idle, until, now, input.name ?? '').one().id
    sql.exec('INSERT INTO mcp_access_tokens (token_hash, grant_id, expires_at) VALUES (?, ?, ?)', accessHash, grantId, accessUntil)
    if (refreshHash !== null) sql.exec('INSERT INTO mcp_refresh_tokens (token_hash, grant_id, expires_at) VALUES (?, ?, ?)', refreshHash, grantId, idle)
    return { grantId, accessToken, scopes: input.scopes, expiresIn: (accessUntil - now) / 1000 }
  })
}

type RefreshRow = GrantRow & { consumed_at: number | null; refresh_expires_at: number }
const refreshRow = (sql: SqlStorage, hash: string) => sql.exec<RefreshRow>(`SELECT ${GRANT_COLUMNS}, r.consumed_at, r.expires_at AS refresh_expires_at
  FROM mcp_refresh_tokens r JOIN mcp_grants g ON g.id = r.grant_id WHERE r.token_hash = ?`, hash).toArray()[0]

/**
 * Rotates a refresh token for `clientId`: the old one is spent, a new pair is issued, and the grant's idle expiry moves
 * forward but never past its absolute expiry. Run it inside a write RPC method. Presenting a spent token revokes the
 * grant, so of two concurrent refreshes one wins and the other's replay ends the grant. While MCP is paused or the
 * account is inactive the refresh fails without revoking (the grant resumes later); a grant whose bindings no longer
 * hold (fingerprints, client, URL) is revoked.
 */
export async function refreshGrant(storage: Storage, refreshToken: unknown, clientId: string, now = Date.now()): Promise<Issued | RefreshError> {
  const { sql } = storage
  const invalidGrant: RefreshError = { error: 'invalid_grant' }
  const hash = await tokenHash(refreshToken, 'rt')
  const first = hash ? refreshRow(sql, hash) : undefined
  if (!hash || !first) return invalidGrant
  const config = runtime(sql)
  const account = activeAccount(sql, first.user_id)
  const [configFp, userFp] = config && account
    ? await Promise.all([configFingerprint(config.binding), userFingerprint(account.passwordHash, account.user.role)])
    : [null, null]
  const accessToken = newToken('at')
  const nextRefresh = newToken('rt')
  const [accessHash, refreshHash] = await Promise.all([sha256Hex(accessToken), sha256Hex(nextRefresh)])
  return storage.transactionSync(() => {
    const row = refreshRow(sql, hash)
    if (!row) return invalidGrant
    if (row.consumed_at !== null) { revoke(sql, row.id, now); return invalidGrant }
    // A role MCP is not open to (`mcp.access`) pauses the grant like an inactive account: refused, not revoked.
    if (row.revoked_at !== null || !config || !account || account.user.must_change_password || !mcpAllows(config, account.user.role)) return invalidGrant
    const bound = row.client_id === clientId && row.resource === config.resource && oauthClientAllowed(config, row.client_id)
      && row.config_fp === configFp && row.user_fp === userFp
    const live = row.expires_at > now && row.idle_expires_at > now && row.refresh_expires_at > now
    const scopes = parseScopes(row.scopes)
    const spent = sql.exec<{ n: number }>('SELECT count(*) AS n FROM mcp_refresh_tokens WHERE grant_id = ? AND consumed_at IS NOT NULL', row.id).one().n
    if (!bound || !live || !scopes || spent >= MAX_SPENT_REFRESH) { revoke(sql, row.id, now); return invalidGrant }
    const idle = Math.min(now + REFRESH_IDLE, row.expires_at)
    const accessUntil = Math.min(now + ACCESS_TTL, row.expires_at)
    sql.exec('UPDATE mcp_refresh_tokens SET consumed_at = ? WHERE token_hash = ?', now, hash)
    sql.exec('INSERT INTO mcp_refresh_tokens (token_hash, grant_id, expires_at) VALUES (?, ?, ?)', refreshHash, row.id, idle)
    sql.exec('INSERT INTO mcp_access_tokens (token_hash, grant_id, expires_at) VALUES (?, ?, ?)', accessHash, row.id, accessUntil)
    sql.exec('UPDATE mcp_grants SET idle_expires_at = ?, last_refreshed_at = ? WHERE id = ?', idle, now, row.id)
    prune(sql, now)
    return { grantId: row.id, accessToken, refreshToken: nextRefresh, scopes, expiresIn: Math.floor((accessUntil - now) / 1000) }
  })
}

/** The user's live connections, newest first. Another user's grant never appears. */
export function listConnections(sql: SqlStorage, userId: number, now = Date.now()): McpConnection[] {
  const rows = sql.exec<GrantRow & { name: string }>(`SELECT ${GRANT_COLUMNS}, g.name FROM mcp_grants g
    WHERE g.user_id = ? AND g.revoked_at IS NULL AND g.expires_at > ? ORDER BY g.id DESC`, userId, now).toArray()
  return rows.flatMap(row => {
    const scopes = parseScopes(row.scopes)
    const manual = row.client_id === MANUAL_CLIENT
    return scopes ? [{ id: row.id, client: manual ? row.name || t('Token akses') : presetByClientId(row.client_id)?.name ?? row.client_id, manual, scopes, created_at: iso(row.created_at), last_refreshed_at: iso(row.last_refreshed_at), expires_at: iso(row.expires_at) }] : []
  })
}

/** Revokes one of the user's own connections. A grant of someone else answers like a missing one (false). */
export function revokeConnection(sql: SqlStorage, userId: number, id: number, now = Date.now()): boolean {
  const done = sql.exec('UPDATE mcp_grants SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL RETURNING id', now, id, userId).toArray().length !== 0
  prune(sql, now)
  return done
}

/** Admin only: ends every grant and drops every pending consent and authorization code. */
export async function revokeAll(storage: Storage, token: string | null, now = Date.now()): Promise<{ revoked: number } | AuthError> {
  const hash = await sessionHash(token)
  return storage.transactionSync(() => {
    const admin = administrator(storage.sql, hash)
    if ('error' in admin) return admin
    const revoked = storage.sql.exec('UPDATE mcp_grants SET revoked_at = ? WHERE revoked_at IS NULL RETURNING id', now).toArray().length
    storage.sql.exec('DELETE FROM mcp_consents')
    storage.sql.exec('DELETE FROM mcp_codes')
    prune(storage.sql, now)
    return { revoked }
  })
}
