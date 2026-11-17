// "Hubungkan Cloudflare": OAuth Authorization Code with PKCE, entirely in the browser (the token endpoint allows CORS
// for the client's origins). Cloudflare issues no refresh token to a self-managed client and the access token lasts an
// hour, so it lives only in the page's memory (decision 6, spike findings).

export const AUTHORIZE_URL = 'https://dash.cloudflare.com/oauth2/auth'
export const TOKEN_URL = 'https://dash.cloudflare.com/oauth2/token'
/** "Workers Admin" is the narrowest scope that can upload a script (spike findings). */
export const SCOPES = ['user-details.read', 'account-settings.read', 'workers-scripts.admin', 'workers-r2.write']
export const CALLBACK_PATH = '/oauth/callback'

const PENDING = 'installer:oauth'

export type Connection = { token: string; expiresAt: number; via: 'oauth' | 'token' }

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
 * On the callback page: exchanges the code for a token and puts `/` back in the address bar. Null elsewhere.
 * Throws an Indonesian message when the user refused or the exchange failed.
 */
export async function finishOAuth(clientId: string): Promise<{ connection: Connection; resume: unknown } | null> {
  if (location.pathname !== CALLBACK_PATH) return null
  const params = new URLSearchParams(location.search)
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { verifier: string; state: string; resume: unknown } | null
  sessionStorage.removeItem(PENDING)
  history.replaceState(null, '', '/')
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
 * Scripts edit and R2 edit on one account, plus account settings read to list it.
 */
export function apiTokenLink() {
  const permissions = [
    { key: 'workers_scripts', type: 'edit' },
    { key: 'workers_r2', type: 'edit' },
    { key: 'account_settings', type: 'read' },
  ]
  const params = new URLSearchParams({ permissionGroupKeys: JSON.stringify(permissions), name: 'Pasang Aplikasi', accountId: '*', zoneId: 'all' })
  return `https://dash.cloudflare.com/profile/api-tokens?${params}`
}
