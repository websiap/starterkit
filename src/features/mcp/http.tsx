import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { clientKey, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import { BUSY_MESSAGE, isBusy } from '@/server/lock'
import { consentLines, tools } from '@/server/tools'
import type { Env } from '@/server/types'
import { presetByClientId } from './clients'
import { ConsentPage, NoticePage } from './consent'
import { t } from '@/locale'

// The OAuth endpoints and discovery documents (docs/mcp/SPEC.md 6 and 7.1). Mounted by src/index.tsx before the page
// middleware and the renderer, so a protocol response never becomes an HTML page or waits for the public settings. The
// canonical URL comes from the settings (`mcpMetadata`), never from Host or forwarded headers. Everything is `no-store`.
// Logic and SQL live in oauth.ts; this file reads the request and shapes the response.

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
const retryAfter = (seconds: number) => ({ ...NO_STORE, 'Retry-After': String(Math.max(1, Math.ceil(seconds))) })

/** The form fields of a request, or null when it is not form-encoded or repeats a parameter (RFC 6749 3.2). */
async function formOf(c: Context<Env>): Promise<Record<string, string> | null> {
  if (!c.req.header('Content-Type')?.startsWith('application/x-www-form-urlencoded')) return null
  const fields = await c.req.formData().catch(() => null)
  if (!fields) return null
  const names = [...new Set(fields.keys())]
  return names.some(name => fields.getAll(name).length > 1) ? null : Object.fromEntries(names.map(name => [name, String(fields.get(name))]))
}

const oauthError = (c: Context<Env>, status: 400 | 404 | 413 | 429 | 503, error: string, description?: string, headers: Record<string, string> = NO_STORE) =>
  c.json({ error, ...(description ? { error_description: description } : {}) }, status, headers)

const tooLarge = bodyLimit({ maxSize: 16 * 1024, onError: c => oauthError(c, 413, 'invalid_request', t('Permintaan terlalu besar.')) })

/** Adds CORS headers for a browser-based client (the Inspector): only the origins of the allowed clients' redirects, never a wildcard. */
function allowOrigin(c: Context<Env>, origins: readonly string[], preflight = false) {
  const origin = c.req.header('Origin')
  if (!origin || !origins.includes(origin)) return
  c.header('Access-Control-Allow-Origin', origin)
  c.header('Vary', 'Origin')
  if (preflight) {
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    c.header('Access-Control-Allow-Headers', 'Content-Type, MCP-Protocol-Version')
    c.header('Access-Control-Max-Age', '600')
  }
}
/** The browser origins to allow; asked of the database only when the request has an Origin at all. */
const originsOf = async (c: Context<Env>) => (c.req.header('Origin') ? (await database(c.env).mcpMetadata())?.origins ?? [] : [])

/** A write that waited too long for a backup is a retryable error in the protocol's own shape. */
async function unlessBusy(c: Context<Env>, run: () => Promise<Response>, answer: (c: Context<Env>) => Response | Promise<Response>) {
  try { return await run() } catch (error) {
    if (isBusy(error)) return answer(c)
    throw error
  }
}

function page(c: Context<Env>, status: 200 | 400 | 403 | 404 | 405 | 429 | 503, body: JSX.Element) {
  c.header('Cache-Control', 'no-store')
  // Not `no-referrer`: with it a browser sends `Origin: null` on the consent form's POST, which the same-site check refuses.
  // `same-origin` keeps the Origin header and sends no referrer to another site (the redirect back to the client).
  c.header('Referrer-Policy', 'same-origin')
  c.header('X-Frame-Options', 'DENY')
  c.header('Content-Security-Policy', "frame-ancestors 'none'")
  return c.html(body, status)
}
const notice = (c: Context<Env>, status: 400 | 403 | 404 | 405 | 429 | 503, title: string, message: string) => page(c, status, <NoticePage title={title} message={message} />)

export const mcpHttp = new Hono<Env>()

mcpHttp.use('/oauth/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next() })
mcpHttp.use('/.well-known/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next() })

// Discovery. Both documents are built from the settings; MCP off answers 404.
mcpHttp.get('/.well-known/oauth-protected-resource/mcp', async (c) => {
  const meta = await database(c.env).mcpMetadata()
  if (!meta) return c.json({ error: 'not_found' }, 404)
  allowOrigin(c, meta.origins)
  return c.json({ resource: meta.resource, authorization_servers: [meta.issuer], scopes_supported: meta.scopes, bearer_methods_supported: ['header'] })
})

mcpHttp.get('/.well-known/oauth-authorization-server', async (c) => {
  const meta = await database(c.env).mcpMetadata()
  if (!meta) return c.json({ error: 'not_found' }, 404)
  allowOrigin(c, meta.origins)
  return c.json({
    issuer: meta.issuer,
    authorization_endpoint: `${meta.issuer}/oauth/authorize`,
    token_endpoint: `${meta.issuer}/oauth/token`,
    ...(meta.registration ? { registration_endpoint: `${meta.issuer}/oauth/register` } : {}),
    revocation_endpoint: `${meta.issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: meta.scopes,
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  })
})

// Authorization: GET validates and shows the consent, POST records the user's decision. Only POST can grant.
mcpHttp.get('/oauth/authorize', c => unlessBusy(c, async () => {
  const url = new URL(c.req.url)
  const result = await database(c.env).mcpAuthorize(clientKey(c), sessionToken(c), url.search)
  switch (result.status) {
    case 'disabled': return notice(c, 404, t('Tidak tersedia'), t('Akses MCP tidak aktif di situs ini.'))
    case 'forbidden': return notice(c, 403, t('Khusus administrator'), t('Akses MCP di situs ini hanya untuk administrator.'))
    case 'invalid': return notice(c, 400, t('Permintaan tidak valid'), t('Klien atau alamat callback tidak dikenal. Mulai lagi dari aplikasi yang meminta akses.'))
    case 'rate_limited': return notice(c, 429, t('Terlalu banyak permintaan'), t('Coba lagi sebentar.'))
    case 'busy': return notice(c, 503, t('Sedang sibuk'), t('Terlalu banyak permintaan akses yang menunggu. Coba lagi sebentar.'))
    case 'redirect': return c.redirect(result.url, 302)
    case 'login': return c.redirect(`/login?${new URLSearchParams({ next: url.pathname + url.search })}`)
    case 'password': return c.redirect('/password')
    case 'consent': return page(c, 200, <ConsentPage nonce={result.nonce} client={presetByClientId(result.clientId)?.name ?? result.clientId} redirectOrigin={result.redirectOrigin} lines={consentLines(tools, result.scopes, result.role)} account={result.account} />)
  }
}, c => notice(c, 503, t('Sedang sibuk'), BUSY_MESSAGE)))

mcpHttp.post('/oauth/authorize', tooLarge, c => unlessBusy(c, async () => {
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return notice(c, 403, t('Ditolak'), t('Permintaan harus berasal dari situs ini.'))
  const fields = await formOf(c)
  const decision = fields?.decision
  if (!fields || (decision !== 'approve' && decision !== 'deny')) return notice(c, 400, t('Permintaan tidak valid'), t('Pilih Izinkan atau Tolak.'))
  const result = await database(c.env).mcpDecide(sessionToken(c), fields.nonce, decision === 'approve')
  if (result.status === 'redirect') return c.redirect(result.url, 303)
  return result.status === 'disabled'
    ? notice(c, 404, t('Tidak tersedia'), t('Akses MCP tidak aktif di situs ini.'))
    : notice(c, 400, t('Permintaan kedaluwarsa'), t('Permintaan ini sudah dipakai, kedaluwarsa, atau bukan milik sesi Anda. Mulai lagi dari aplikasi yang meminta akses.'))
}, c => notice(c, 503, t('Sedang sibuk'), BUSY_MESSAGE)))

// Registration, for a client that registers itself (Gemini): JSON in, the preset's fixed client ID out. Nothing is stored.
mcpHttp.post('/oauth/register', tooLarge, c => unlessBusy(c, async () => {
  if (!c.req.header('Content-Type')?.startsWith('application/json')) return oauthError(c, 400, 'invalid_client_metadata', t('Gunakan application/json.'))
  const body = await c.req.json().catch(() => null)
  const result = await database(c.env).mcpRegister(clientKey(c), body)
  allowOrigin(c, await originsOf(c))
  if (result.ok) return c.json(result.body, 201, NO_STORE)
  return oauthError(c, result.status, result.error, result.description, result.retryAfter ? retryAfter(result.retryAfter) : NO_STORE)
}, c => oauthError(c, 503, 'temporarily_unavailable', BUSY_MESSAGE, retryAfter(5))))

// Tokens and revocation: form-encoded, no cookies, public clients.
mcpHttp.post('/oauth/token', tooLarge, c => unlessBusy(c, async () => {
  const fields = await formOf(c)
  if (!fields) return oauthError(c, 400, 'invalid_request', t('Gunakan application/x-www-form-urlencoded tanpa parameter ganda.'))
  const result = await database(c.env).mcpToken(clientKey(c), fields)
  allowOrigin(c, await originsOf(c))
  if (result.ok) return c.json(result.body, 200, NO_STORE)
  return oauthError(c, result.status, result.error, result.description, result.retryAfter ? retryAfter(result.retryAfter) : NO_STORE)
}, c => oauthError(c, 503, 'temporarily_unavailable', BUSY_MESSAGE, retryAfter(5))))

mcpHttp.post('/oauth/revoke', tooLarge, c => unlessBusy(c, async () => {
  const fields = await formOf(c)
  if (!fields) return oauthError(c, 400, 'invalid_request', t('Gunakan application/x-www-form-urlencoded tanpa parameter ganda.'))
  const { retryAfter: wait } = await database(c.env).mcpRevokeToken(clientKey(c), fields.token, fields.client_id)
  allowOrigin(c, await originsOf(c))
  return wait === null ? c.body(null, 200, NO_STORE) : oauthError(c, 429, 'temporarily_unavailable', t('Terlalu banyak permintaan.'), retryAfter(wait))
}, c => oauthError(c, 503, 'temporarily_unavailable', BUSY_MESSAGE, retryAfter(5))))

// Preflight for browser-based clients, and a JSON 405 for any other method on these exact paths.
for (const path of ['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server', '/oauth/register', '/oauth/token', '/oauth/revoke']) {
  mcpHttp.options(path, async (c) => { allowOrigin(c, await originsOf(c), true); return c.body(null, 204) })
}
for (const [path, allow] of [['/.well-known/oauth-protected-resource/mcp', 'GET, OPTIONS'], ['/.well-known/oauth-authorization-server', 'GET, OPTIONS'], ['/oauth/register', 'POST, OPTIONS'], ['/oauth/token', 'POST, OPTIONS'], ['/oauth/revoke', 'POST, OPTIONS']] as const) {
  mcpHttp.all(path, c => c.json({ error: 'method_not_allowed' }, 405, { Allow: allow }))
}
mcpHttp.all('/oauth/authorize', (c) => { c.header('Allow', 'GET, POST'); return notice(c, 405, t('Metode tidak didukung'), t('Gunakan GET atau POST.')) })
