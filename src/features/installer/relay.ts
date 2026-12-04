// The relay (docs/decisions/0002-web-installer.md, decision 7). The Cloudflare API sends no CORS headers, so the
// installer page calls it through this Worker: exactly one Cloudflare API call per request, the method and path checked
// against the list below, the body passed through unread, the token passed through and never stored or logged.
//
// Two kinds of calls: `json` ones arrive at POST /api/relay as a JSON envelope, `multipart` ones (the script upload,
// asset buckets) at POST /api/relay/upload with the upstream body as is.
import type { Context } from 'hono'
import type { Env } from '@/server/types'

export const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4'

export type RelayKind = 'json' | 'multipart'
type Rule = { method: 'GET' | 'POST' | 'PUT'; path: RegExp; kind: RelayKind }

const ACCOUNT = '[0-9a-f]{32}'
const SCRIPT = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
const BUCKET = '[a-z0-9][a-z0-9-]{1,61}[a-z0-9]'
const NAMESPACE = '[0-9a-f]{32}'
const INDEX = '[a-z][a-z0-9_-]{0,62}[a-z0-9]'
const QUERY = '(?:\\?[A-Za-z0-9_=&:,.%-]*)?'
const rule = (method: Rule['method'], path: string, kind: RelayKind = 'json'): Rule =>
  ({ method, path: new RegExp(`^${path.replace(/:account/g, ACCOUNT).replace(/:script/g, SCRIPT).replace(/:bucket/g, BUCKET).replace(/:namespace/g, NAMESPACE).replace(/:index/g, INDEX)}$`), kind })

/** Every Cloudflare API call the installer makes. Nothing deletes, and nothing reaches outside Workers, R2, Vectorize indexes, the kit, and a Worker's custom domains. */
export const RULES: readonly Rule[] = [
  rule('GET', `/accounts${QUERY}`),
  rule('GET', '/accounts/:account/workers/subdomain'),
  rule('PUT', '/accounts/:account/workers/subdomain'),
  rule('GET', `/accounts/:account/workers/scripts${QUERY}`),
  rule('GET', '/accounts/:account/workers/scripts/:script/settings'),
  rule('PUT', '/accounts/:account/workers/scripts/:script', 'multipart'),
  rule('PUT', '/accounts/:account/workers/scripts/:script/schedules'),
  rule('POST', '/accounts/:account/workers/scripts/:script/assets-upload-session'),
  rule('POST', '/accounts/:account/workers/assets/upload\\?base64=true', 'multipart'),
  rule('GET', '/accounts/:account/workers/scripts/:script/subdomain'),
  rule('POST', '/accounts/:account/workers/scripts/:script/subdomain'),
  // Custom domains (deploy/domain.ts): the account's zones, and a Worker's domains. Never a zone's DNS or settings.
  rule('GET', `/zones${QUERY}`),
  rule('GET', `/accounts/:account/workers/domains${QUERY}`),
  rule('PUT', '/accounts/:account/workers/domains'),
  rule('GET', `/accounts/:account/r2/buckets${QUERY}`),
  rule('GET', '/accounts/:account/r2/buckets/:bucket'),
  rule('POST', '/accounts/:account/r2/buckets'),
  // Vectorize (deploy/install.ts): list (the token probe), read and create an index, list and create its metadata
  // indexes. Never its vectors, never a delete.
  rule('GET', '/accounts/:account/vectorize/v2/indexes'),
  rule('GET', '/accounts/:account/vectorize/v2/indexes/:index'),
  rule('POST', '/accounts/:account/vectorize/v2/indexes'),
  rule('GET', '/accounts/:account/vectorize/v2/indexes/:index/metadata_index/list'),
  rule('POST', '/accounts/:account/vectorize/v2/indexes/:index/metadata_index/create'),
  // The recovery kit (deploy/kit.ts): a namespace, and only its one key.
  rule('GET', `/accounts/:account/storage/kv/namespaces${QUERY}`),
  rule('POST', '/accounts/:account/storage/kv/namespaces'),
  rule('GET', '/accounts/:account/storage/kv/namespaces/:namespace/values/kit'),
  rule('PUT', '/accounts/:account/storage/kv/namespaces/:namespace/values/kit'),
]

/** Whether the relay makes this call. `path` is below /client/v4, with its query. Pure, for tests. */
export const allowed = (kind: RelayKind, method: string, path: string) =>
  path.length <= 512 && RULES.some(entry => entry.kind === kind && entry.method === method && entry.path.test(path))

/** An OAuth access token, an API token, or an assets upload JWT: `Bearer` and URL-safe characters only. */
export const BEARER = /^Bearer [A-Za-z0-9._~+/=-]{20,4096}$/

const error = (c: Context<Env>, status: 400 | 401 | 403 | 429, message: string) => c.json({ success: false, errors: [{ code: status, message }], relay: true }, status)

/** Per signed-in user (the routes need a session). Undefined when within the limit; otherwise the response to send. */
export async function rateLimited(c: Context<Env>) {
  const key = `user:${c.get('user').id}`
  const { success } = await c.env.RELAY_LIMIT.limit({ key })
  return success ? undefined : error(c, 429, 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.')
}

/**
 * Makes the call and answers with Cloudflare's status and JSON body, nothing else of its headers (no cookies).
 * `body` is passed through unread.
 */
export async function relay(c: Context<Env>, kind: RelayKind, method: string, path: string, body: BodyInit | null, contentType?: string) {
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return error(c, 401, 'Hubungkan akun Cloudflare terlebih dahulu.')
  if (!allowed(kind, method, path)) return error(c, 403, 'Panggilan API ini tidak diizinkan oleh installer.')
  const headers: Record<string, string> = { Authorization: authorization }
  if (contentType) headers['Content-Type'] = contentType
  const upstream = await fetch(CLOUDFLARE_API + path, { method, headers, body: method === 'GET' ? null : body, redirect: 'manual' })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json', 'Cache-Control': 'no-store' },
  })
}
