// "Hubungkan Cloudflare": OAuth Authorization Code with PKCE, entirely in the browser (the token endpoint allows CORS
// for the client's origins). Cloudflare issues no refresh token to a self-managed client and the access token lasts an
// hour, so it is kept only for this tab: in sessionStorage, which survives a refresh, is gone when the tab closes, and
// is not used past its expiry (decision 6, spike findings).

export const AUTHORIZE_URL = 'https://dash.cloudflare.com/oauth2/auth'
export const TOKEN_URL = 'https://dash.cloudflare.com/oauth2/token'
/**
 * "Workers Admin" is the narrowest scope that can upload a script (spike findings). KV write keeps the recovery kit
 * (deploy/kit.ts). Every scope here must be allowed on the OAuth client, or Cloudflare answers `invalid_scope`.
 */
export const SCOPES = [
  'user-details.read', 'account-settings.read', 'workers-scripts.admin', 'workers-r2.write', 'workers-kv-storage.write',
]
/** The redirect URI registered with the OAuth client. It sends the browser on to RETURN_PATH with the same query. */
export const CALLBACK_PATH = '/oauth/callback'
/** The installer page in /app, where the code is exchanged. */
export const RETURN_PATH = '/app/pasang'

const PENDING = 'installer:oauth'

export type Connection = { token: string; expiresAt: number; via: 'oauth' | 'token' }

const CONNECTION = 'installer:connection'
/** A token this close to its end is not worth resuming: the install would stop halfway. */
const EXPIRY_MARGIN_MS = 60_000

/** What `rememberConnection` stored, when it is still valid at `now`. Pure, for tests. */
export function parseStored(raw: string | null, now: number): { connection: Connection; accountId: string } | null {
  try {
    const stored = JSON.parse(raw ?? 'null') as { connection?: Connection; accountId?: string } | null
    const connection = stored?.connection
    if (!connection || typeof connection.token !== 'string' || !connection.token || typeof connection.expiresAt !== 'number') return null
    if (connection.via !== 'oauth' && connection.via !== 'token') return null
    if (connection.expiresAt - EXPIRY_MARGIN_MS <= now) return null
    return { connection, accountId: typeof stored?.accountId === 'string' ? stored.accountId : '' }
  } catch {
    return null
  }
}

/** Keeps the connection (and the chosen account) for this tab, so a refresh does not ask again. */
export const rememberConnection = (connection: Connection, accountId: string) =>
  sessionStorage.setItem(CONNECTION, JSON.stringify({ connection, accountId }))

/** The connection of this tab, or null when none was kept or it has expired (then it is removed). */
export function restoreConnection() {
  const found = parseStored(sessionStorage.getItem(CONNECTION), Date.now())
  if (!found) sessionStorage.removeItem(CONNECTION)
  return found
}

export const forgetConnection = () => sessionStorage.removeItem(CONNECTION)

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Sends the browser to Cloudflare's consent screen. `resume` is restored by finishOAuth (the chosen app, say). */
export async function startOAuth(clientId: string, resume: unknown = null) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)))
  sessionStorage.setItem(PENDING, JSON.stringify({ verifier, state, resume }))
  const url = new URL(AUTHORIZE_URL)
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: location.origin + CALLBACK_PATH, scope: SCOPES.join(' '),
    state, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString()
  location.assign(url.toString())
}

/**
 * Back from Cloudflare (RETURN_PATH with `state` or `error`): exchanges the code for a token and clears the query from
 * the address bar. Null otherwise. Throws an Indonesian message when the user refused or the exchange failed.
 */
export async function finishOAuth(clientId: string): Promise<{ connection: Connection; resume: unknown } | null> {
  const params = new URLSearchParams(location.search)
  if (location.pathname !== RETURN_PATH || (!params.has('state') && !params.has('error'))) return null
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { verifier: string; state: string; resume: unknown } | null
  sessionStorage.removeItem(PENDING)
  history.replaceState(null, '', RETURN_PATH)
  if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'Izin ke akun Cloudflare ditolak.' : `Cloudflare menolak: ${params.get('error_description') ?? params.get('error')}`)
  if (!pending || params.get('state') !== pending.state || !params.get('code')) throw new Error('Sesi login kedaluwarsa. Hubungkan lagi.')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: params.get('code')!, redirect_uri: location.origin + CALLBACK_PATH, client_id: clientId, code_verifier: pending.verifier }),
  }).catch(() => null)
  const body = await response?.json().catch(() => null) as { access_token?: string; expires_in?: number } | null
  if (!response?.ok || !body?.access_token) throw new Error('Gagal menukar kode login Cloudflare. Hubungkan lagi.')
  return { connection: { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, via: 'oauth' }, resume: pending.resume }
}

/**
 * The dashboard's "create token" page with the permissions filled in (the narrow alternative to OAuth): Workers
 * Scripts edit, R2 edit, and KV edit (the recovery kit) on one account, plus account settings read to list it.
 * `domain` asks for a different token, for the custom domain page only: Workers Scripts edit, plus Zone read, DNS
 * edit, and Workers Routes edit on the account's zones. The install token never gets zone permissions.
 */
export function apiTokenLink(options: { domain?: boolean } = {}) {
  const permissions = options.domain ? [
    { key: 'workers_scripts', type: 'edit' },
    { key: 'account_settings', type: 'read' },
    { key: 'zone', type: 'read' },
    { key: 'dns', type: 'edit' },
    { key: 'workers_routes', type: 'edit' },
  ] : [
    { key: 'workers_scripts', type: 'edit' },
    { key: 'workers_r2', type: 'edit' },
    { key: 'workers_kv_storage', type: 'edit' }, // the recovery kit (deploy/kit.ts)
    { key: 'account_settings', type: 'read' },
  ]
  const params = new URLSearchParams({ permissionGroupKeys: JSON.stringify(permissions), name: options.domain ? 'Websiap domain' : 'Websiap', accountId: '*', zoneId: 'all' })
  return `https://dash.cloudflare.com/profile/api-tokens?${params}`
}
