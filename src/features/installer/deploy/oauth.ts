// "Hubungkan Cloudflare": OAuth Authorization Code with PKCE, entirely in the browser (the token endpoint allows CORS
// for the client's origins). Cloudflare issues no refresh token to a self-managed client and the access token lasts an
// hour, so it is kept only for this tab (connections.ts) and never remembered on the device (decision 6, spike findings).

export const AUTHORIZE_URL = 'https://dash.cloudflare.com/oauth2/auth'
export const TOKEN_URL = 'https://dash.cloudflare.com/oauth2/token'
/**
 * "Workers Admin" is the narrowest scope that can upload a script (spike findings). KV write keeps the recovery kit
 * (deploy/kit.ts). Vectorize write creates an app's Vectorize indexes; a Workers AI binding needs no scope of its own
 * (deploying a binding needs no permission on what it binds). Account analytics read gives the accounts page its usage
 * figures (usage.ts). Every scope here must be allowed on the OAuth client, or
 * Cloudflare answers `invalid_scope`.
 */
export const SCOPES = [
  'user-details.read', 'account-settings.read', 'workers-scripts.admin', 'workers-r2.write', 'workers-kv-storage.write', 'vectorize.write', 'account-analytics.read',
]
/** The redirect URI registered with the OAuth client. It sends the browser on to RETURN_PATH with the same query. */
export const CALLBACK_PATH = '/oauth/callback'
/** The installer page in /app, where the code is exchanged. */
export const RETURN_PATH = '/app/pasang'

const PENDING = 'installer:oauth'

import type { NewToken } from './connections'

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
export async function finishOAuth(clientId: string, onResume: (resume: unknown) => void): Promise<{ token: NewToken; resume: unknown } | null> {
  const params = new URLSearchParams(location.search)
  if (location.pathname !== RETURN_PATH || (!params.has('state') && !params.has('error'))) return null
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { verifier: string; state: string; resume: unknown } | null
  sessionStorage.removeItem(PENDING)
  history.replaceState(history.state, '', RETURN_PATH)
  if (!pending || params.get('state') !== pending.state) throw new Error('Sesi login kedaluwarsa. Hubungkan lagi.')
  onResume(pending.resume)
  if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'Izin ke akun Cloudflare ditolak.' : `Cloudflare menolak: ${params.get('error_description') ?? params.get('error')}`)
  if (!params.get('code')) throw new Error('Sesi login kedaluwarsa. Hubungkan lagi.')
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: params.get('code')!, redirect_uri: location.origin + CALLBACK_PATH, client_id: clientId, code_verifier: pending.verifier }),
  }).catch(() => null)
  const body = await response?.json().catch(() => null) as { access_token?: string; expires_in?: number } | null
  if (!response?.ok || !body?.access_token) throw new Error('Gagal menukar kode login Cloudflare. Hubungkan lagi.')
  return { token: { token: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000, via: 'oauth', remember: false }, resume: pending.resume }
}

/**
 * The dashboard's "create token" page with the permissions filled in: one token per Cloudflare account does everything
 * the installer offers. Workers Scripts edit and R2 edit (installing), Vectorize edit (apps with a Vectorize index), KV
 * edit (the recovery kit), account settings read (listing the account), and Zone read, DNS edit, and Workers Routes
 * edit (custom domains). OAuth asks for no zone scope, so a domain needs this token. `vectorize` is not in Cloudflare's
 * published list of short keys, and a user-token link drops a key it does not know without a word: the token probe
 * (connections.ts) and the install's own check catch a token without it.
 */
export function apiTokenLink() {
  const permissions = [
    { key: 'workers_scripts', type: 'edit' },
    { key: 'workers_r2', type: 'edit' },
    { key: 'vectorize', type: 'edit' }, // apps with a Vectorize index (deploy/install.ts)
    { key: 'workers_kv_storage', type: 'edit' }, // the recovery kit (deploy/kit.ts)
    { key: 'account_settings', type: 'read' },
    { key: 'account_analytics', type: 'read' }, // resource usage on the accounts page (usage.ts)
    { key: 'zone', type: 'read' },
    { key: 'dns', type: 'edit' },
    { key: 'workers_routes', type: 'edit' },
  ]
  const params = new URLSearchParams({ permissionGroupKeys: JSON.stringify(permissions), name: 'Websiap', accountId: '*', zoneId: 'all' })
  return `https://dash.cloudflare.com/profile/api-tokens?${params}`
}
