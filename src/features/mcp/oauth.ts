// Runs inside the Db Durable Object, except `parseAuthorize` and `clientRedirect`, which are pure. The OAuth
// authorization-code flow with PKCE (docs/mcp/SPEC.md 7): a signed-in user approves a consent bound to their browser
// session, approval stores a one-time code, and the code is exchanged once for the grant's tokens (server.ts).
// Hashing is awaited before the synchronous SQL steps and never between a check and the write that depends on it.
import type { AuthRole } from '@/features/auth/contract'
import { activeAccount, sessionHash, sessionUser } from '@/features/auth/server'
import { allowsRedirect } from './clients'
import type { McpRuntime } from './config'
import { browserOrigins, mcpAllows } from './config'
import { MCP_SCOPES, parseScopes, type McpScope } from './contract'
import { rateWindowsOf } from './limits'
import { issueGrant, prune, refreshGrant, revoke, runtime, type Issued } from './server'
import { newToken, sha256Hex, tokenHash } from './tokens'
import { t } from '@/locale'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const MINUTE = 60_000
export const CONSENT_TTL = 10 * MINUTE
export const CODE_TTL = 60_000
/** Consents and codes waiting at once. Checked in the inserting transaction. */
export const MAX_PENDING = 200
/** Authorize, token and revoke requests per client IP per minute. */
export const OAUTH_PER_MINUTE = 30
const MAX_STATE = 512
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/

// ---- Pure -------------------------------------------------------------------------------------------------------

export type AuthorizeRequest = { clientId: string; redirectUri: string; scopes: McpScope[]; state: string | null; challenge: string }

export type AuthorizeParse =
  | { ok: true; request: AuthorizeRequest }
  /** The client or redirect is not a registered one: show an error page, never redirect to an untrusted address. */
  | { ok: false; local: true }
  /** The client and redirect are registered: the error goes back to the client, with its `state`. */
  | { ok: false; local: false; error: string; description: string; redirectUri: string; state: string | null }

/** Validates an authorization request against the live configuration. */
export function parseAuthorize(query: URLSearchParams, config: McpRuntime): AuthorizeParse {
  // `undefined` marks a parameter sent more than once, which the protocol forbids.
  const once = (name: string) => { const all = query.getAll(name); return all.length > 1 ? undefined : all[0] ?? null }
  const clientId = once('client_id')
  const redirectUri = once('redirect_uri')
  const client = typeof clientId === 'string' ? config.clients.find(preset => preset.clientId === clientId) : undefined
  if (!client || typeof redirectUri !== 'string' || !allowsRedirect(client, redirectUri)) return { ok: false, local: true }

  const state = once('state')
  const fail = (error: string, description: string): AuthorizeParse =>
    ({ ok: false, local: false, error, description, redirectUri, state: typeof state === 'string' && state.length <= MAX_STATE ? state : null })
  const responseType = once('response_type')
  const method = once('code_challenge_method')
  const challenge = once('code_challenge')
  const scope = once('scope')
  const resource = once('resource')
  if ([state, responseType, method, challenge, scope, resource].includes(undefined)) return fail('invalid_request', t('Parameter tidak boleh diulang.'))
  if (typeof state === 'string' && state.length > MAX_STATE) return fail('invalid_request', t('Parameter state terlalu panjang.'))
  if (responseType !== 'code') return fail('unsupported_response_type', t('Hanya response_type=code yang didukung.'))
  if (method !== 'S256' || typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return fail('invalid_request', t('Gunakan PKCE dengan code_challenge_method=S256.'))
  if (resource !== config.resource) return fail('invalid_target', t('Parameter resource harus berupa alamat /mcp server ini.'))
  // No scope asked means read only: the least a client can have.
  const scopes = scope === null ? (['mcp:read'] satisfies McpScope[]) : parseScopes(scope)
  if (!scopes) return fail('invalid_scope', t('Scope yang didukung: {scopes}.', { scopes: MCP_SCOPES.join(', ') }))
  return { ok: true, request: { clientId: client.clientId, redirectUri, scopes, state: typeof state === 'string' ? state : null, challenge } }
}

/** `redirectUri` with the response parameters, the issuer (RFC 9207) and the client's `state` added. */
export function clientRedirect(redirectUri: string, issuer: string, params: Record<string, string>, state: string | null) {
  const url = new URL(redirectUri)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  if (state !== null) url.searchParams.set('state', state)
  url.searchParams.set('iss', issuer)
  return url.toString()
}

// ---- Metadata ---------------------------------------------------------------------------------------------------

/** What the two discovery documents and CORS are built from, or null while MCP is off. Read from settings, never from the request. */
export function metadata(sql: SqlStorage) {
  const config = runtime(sql)
  return config ? { issuer: config.origin, resource: config.resource, scopes: [...MCP_SCOPES], origins: browserOrigins(config), registration: config.clients.some(client => client.dynamic) } : null
}

// ---- Registration -----------------------------------------------------------------------------------------------

const MAX_REGISTERED_REDIRECTS = 6

export type Registered =
  | { ok: true; body: { client_id: string; client_name: string; redirect_uris: string[]; grant_types: string[]; response_types: string[]; token_endpoint_auth_method: 'none' } }
  | { ok: false; status: 400 | 404 | 429; error: string; description?: string; retryAfter?: number }

/**
 * POST /oauth/register (RFC 7591), for the allowed presets that register themselves (SPEC 7.2). Stateless: nothing is
 * stored, so there is nothing to fill up. The answer is the preset's fixed client ID. What protects the flow is that
 * the redirect URIs must match the preset's patterns now, and `parseAuthorize` checks the redirect again at each
 * authorization. Anything else the client sends (its name, its auth method) is ignored: the consent page names the preset.
 */
export function registerClient(sql: SqlStorage, state: DurableObjectState, ip: unknown, body: unknown, now = Date.now()): Registered {
  const wait = throttled(state, ip, now)
  if (wait !== null) return { ok: false, status: 429, error: 'temporarily_unavailable', description: t('Terlalu banyak permintaan.'), retryAfter: wait }
  const dynamic = runtime(sql)?.clients.filter(client => client.dynamic) ?? []
  if (dynamic.length === 0) return { ok: false, status: 404, error: 'not_found' }
  const uris = typeof body === 'object' && body !== null ? (body as { redirect_uris?: unknown }).redirect_uris : undefined
  const valid = Array.isArray(uris) && uris.length > 0 && uris.length <= MAX_REGISTERED_REDIRECTS && uris.every((uri): uri is string => typeof uri === 'string')
  const client = valid ? dynamic.find(preset => uris.every(uri => allowsRedirect(preset, uri))) : undefined
  if (!valid || !client) return { ok: false, status: 400, error: 'invalid_redirect_uri', description: t('redirect_uris tidak diizinkan.') }
  return { ok: true, body: { client_id: client.clientId, client_name: client.name, redirect_uris: uris, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' } }
}

// ---- Authorization ----------------------------------------------------------------------------------------------

export type Begin =
  | { status: 'disabled' | 'invalid' | 'login' | 'password' | 'busy' | 'forbidden' }
  | { status: 'rate_limited'; retryAfter: number }
  | { status: 'redirect'; url: string }
  | { status: 'consent'; nonce: string; clientId: string; redirectOrigin: string; scopes: McpScope[]; account: string; role: AuthRole }

const throttled = (state: DurableObjectState, ip: unknown, now: number) => rateWindowsOf(state).hit(`oauth:${typeof ip === 'string' ? ip.slice(0, 64) : ''}`, OAUTH_PER_MINUTE, MINUTE, now)

const pending = (sql: SqlStorage, now: number) =>
  sql.exec<{ n: number }>('SELECT (SELECT count(*) FROM mcp_consents WHERE expires_at > ?) + (SELECT count(*) FROM mcp_codes WHERE expires_at > ?) AS n', now, now).one().n

/**
 * GET /oauth/authorize. Validates the request, then answers what the Worker should do: an error page (unknown client or
 * redirect), an error back to the client, a login, a password change, or the consent page. Only a signed-in user whose
 * request is valid gets a consent row; a GET never grants.
 */
export async function beginAuthorization(storage: Storage, state: DurableObjectState, ip: unknown, token: string | null, query: unknown, now = Date.now()): Promise<Begin> {
  const { sql } = storage
  const wait = throttled(state, ip, now)
  if (wait !== null) return { status: 'rate_limited', retryAfter: wait }
  if (!runtime(sql)) return { status: 'disabled' }
  const hash = await sessionHash(token)
  const nonce = newToken('cn')
  const nonceHash = await sha256Hex(nonce)
  return storage.transactionSync((): Begin => {
    const config = runtime(sql)
    if (!config) return { status: 'disabled' }
    const parsed = parseAuthorize(new URLSearchParams(typeof query === 'string' ? query : ''), config)
    if (!parsed.ok) {
      return parsed.local ? { status: 'invalid' } : { status: 'redirect', url: clientRedirect(parsed.redirectUri, config.origin, { error: parsed.error, error_description: parsed.description }, parsed.state) }
    }
    const session = sessionUser(sql, hash)
    const account = session ? activeAccount(sql, session.id) : null
    if (!account || !hash) return { status: 'login' }
    if (account.user.must_change_password) return { status: 'password' }
    if (!mcpAllows(config, account.user.role)) return { status: 'forbidden' }
    prune(sql, now)
    if (pending(sql, now) >= MAX_PENDING) return { status: 'busy' }
    const { request } = parsed
    sql.exec(`INSERT INTO mcp_consents (nonce_hash, user_id, session_hash, client_id, redirect_uri, scopes, state, code_challenge, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, nonceHash, account.user.id, hash, request.clientId, request.redirectUri, request.scopes.join(' '), request.state, request.challenge, now + CONSENT_TTL)
    return { status: 'consent', nonce, clientId: request.clientId, redirectOrigin: new URL(request.redirectUri).origin, scopes: request.scopes, account: account.user.display_name || account.user.username, role: account.user.role }
  })
}

export type Decision = { status: 'disabled' | 'invalid' } | { status: 'redirect'; url: string }

type ConsentRow = { user_id: number; session_hash: string; client_id: string; redirect_uri: string; scopes: string; state: string | null; code_challenge: string; expires_at: number }

/**
 * POST /oauth/authorize. Only the browser session and user the consent was made for may decide, once. The decision is
 * checked again against the live configuration and account before a code is stored.
 */
export async function decideAuthorization(storage: Storage, token: string | null, nonce: unknown, approve: boolean, now = Date.now()): Promise<Decision> {
  const { sql } = storage
  const hash = await sessionHash(token)
  const nonceHash = await tokenHash(nonce, 'cn')
  if (!hash || !nonceHash) return { status: 'invalid' }
  const code = newToken('ac')
  const codeHash = await sha256Hex(code)
  return storage.transactionSync((): Decision => {
    const config = runtime(sql)
    if (!config) return { status: 'disabled' }
    prune(sql, now)
    const row = sql.exec<ConsentRow>('SELECT * FROM mcp_consents WHERE nonce_hash = ?', nonceHash).toArray()[0]
    if (!row || row.expires_at <= now || row.session_hash !== hash) return { status: 'invalid' }
    const session = sessionUser(sql, hash)
    const account = session ? activeAccount(sql, session.id) : null
    if (!account || account.user.id !== row.user_id || account.user.must_change_password || !mcpAllows(config, account.user.role)) return { status: 'invalid' }
    sql.exec('DELETE FROM mcp_consents WHERE nonce_hash = ?', nonceHash)
    const client = config.clients.find(preset => preset.clientId === row.client_id)
    if (!client || !allowsRedirect(client, row.redirect_uri)) return { status: 'invalid' }
    const to = (params: Record<string, string>): Decision => ({ status: 'redirect', url: clientRedirect(row.redirect_uri, config.origin, params, row.state) })
    if (!approve) return to({ error: 'access_denied', error_description: t('Pengguna menolak permintaan akses.') })
    if (pending(sql, now) >= MAX_PENDING) return to({ error: 'temporarily_unavailable', error_description: t('Terlalu banyak permintaan. Coba lagi sebentar.') })
    sql.exec(`INSERT INTO mcp_codes (code_hash, user_id, client_id, redirect_uri, resource, scopes, code_challenge, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, codeHash, row.user_id, row.client_id, row.redirect_uri, config.resource, row.scopes, row.code_challenge, now + CODE_TTL)
    return to({ code })
  })
}

// ---- Tokens -----------------------------------------------------------------------------------------------------

export type TokenBody = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }
export type TokenResult =
  | { ok: true; body: TokenBody }
  | { ok: false; status: 400 | 404 | 429; error: string; description?: string; retryAfter?: number }

const bodyOf = (issued: Issued): TokenResult => ({
  ok: true,
  body: { access_token: issued.accessToken, token_type: 'Bearer', expires_in: issued.expiresIn, refresh_token: issued.refreshToken, scope: issued.scopes.join(' ') },
})
const refuse = (error: string, description: string): TokenResult => ({ ok: false, status: 400, error, description })
const invalidGrant = refuse('invalid_grant', t('Kode atau token tidak valid, sudah dipakai, atau kedaluwarsa.'))

/** The PKCE S256 challenge of a verifier: base64url of its SHA-256. */
async function s256(verifier: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

type CodeRow = { user_id: number; client_id: string; redirect_uri: string; resource: string; scopes: string; code_challenge: string; expires_at: number }

/** POST /oauth/token: an authorization code or a refresh token for new tokens. `params` are the form fields, none repeated. */
export async function tokenRequest(storage: Storage, state: DurableObjectState, ip: unknown, params: Record<string, string>, now = Date.now()): Promise<TokenResult> {
  const { sql } = storage
  const wait = throttled(state, ip, now)
  if (wait !== null) return { ok: false, status: 429, error: 'temporarily_unavailable', description: t('Terlalu banyak permintaan.'), retryAfter: wait }
  const config = runtime(sql)
  if (!config) return { ok: false, status: 404, error: 'not_found' }
  const field = (name: string) => (params && Object.hasOwn(params, name) && typeof params[name] === 'string' ? params[name]! : undefined)
  const clientId = field('client_id')
  if (!config.clients.some(preset => preset.clientId === clientId)) return refuse('invalid_client', t('Klien tidak dikenal atau tidak diizinkan.'))

  if (field('grant_type') === 'refresh_token') {
    const issued = await refreshGrant(storage, field('refresh_token'), clientId!, now)
    return 'error' in issued ? invalidGrant : bodyOf(issued)
  }
  if (field('grant_type') !== 'authorization_code') return refuse('unsupported_grant_type', t('Gunakan authorization_code atau refresh_token.'))

  const verifier = field('code_verifier')
  const redirectUri = field('redirect_uri')
  if (!verifier || !VERIFIER.test(verifier) || !redirectUri) return refuse('invalid_request', t('code_verifier dan redirect_uri wajib diisi.'))
  const [codeHash, challenge] = await Promise.all([tokenHash(field('code'), 'ac'), s256(verifier)])
  if (!codeHash) return invalidGrant
  // One statement, so of two concurrent exchanges exactly one gets the row. A wrong verifier or redirect still spends the code.
  const claimed = sql.exec<CodeRow>('DELETE FROM mcp_codes WHERE code_hash = ? RETURNING user_id, client_id, redirect_uri, resource, scopes, code_challenge, expires_at', codeHash).toArray()[0]
  const resource = field('resource')
  const scopes = claimed ? parseScopes(claimed.scopes) : null
  if (!claimed || !scopes || claimed.expires_at <= now || claimed.client_id !== clientId || claimed.redirect_uri !== redirectUri
    || claimed.code_challenge !== challenge || claimed.resource !== config.resource || (resource !== undefined && resource !== claimed.resource)) return invalidGrant
  const issued = await issueGrant(storage, { userId: claimed.user_id, clientId: claimed.client_id, scopes }, now)
  if ('error' in issued) return issued.error === 'too_many_grants' ? refuse('invalid_grant', t('Terlalu banyak koneksi aktif. Cabut salah satu di halaman Koneksi MCP lalu coba lagi.')) : invalidGrant
  return bodyOf(issued)
}

/**
 * POST /oauth/revoke (RFC 7009). Always succeeds from the caller's side, whatever the token was. An access or refresh
 * token of the named client ends its whole grant. Returns seconds to wait when the IP is over its ceiling.
 */
export async function revokeToken(storage: Storage, state: DurableObjectState, ip: unknown, token: unknown, clientId: unknown, now = Date.now()): Promise<{ retryAfter: number | null }> {
  const wait = throttled(state, ip, now)
  if (wait !== null) return { retryAfter: wait }
  const [access, refresh] = await Promise.all([tokenHash(token, 'at'), tokenHash(token, 'rt')])
  const hash = access ?? refresh
  if (!hash || typeof clientId !== 'string') return { retryAfter: null }
  storage.transactionSync(() => {
    const { sql } = storage
    const table = access ? 'mcp_access_tokens' : 'mcp_refresh_tokens'
    const grant = sql.exec<{ id: number; client_id: string }>(`SELECT g.id, g.client_id FROM ${table} t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.token_hash = ?`, hash).toArray()[0]
    if (grant?.client_id === clientId) revoke(sql, grant.id, now)
  })
  return { retryAfter: null }
}
