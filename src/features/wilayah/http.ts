// What every Worker endpoint does around its answer (docs/wilayah/SPEC.md, "Worker endpoints", "Rate limit"): the
// per-IP rate limit, the data version, ETag and 304, the Cache API, and the response headers. CORS is added by the
// starter for the plugin's serverApi prefix, on every status.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { readerOf, readJson, type Read } from './files'
import { NoData } from './lookup'

export const CACHE_CONTROL = 'public, max-age=3600'
const RETRY_AFTER = 60

// The DOM lib and @cloudflare/workers-types both declare `CacheStorage`; with skipLibCheck the DOM interface wins and
// hides the Workers' `default` cache (as in usecase/donations' wilayah.ts).
type CacheApi = { match(key: Request): Promise<Response | undefined>; put(key: Request, response: Response): Promise<void> }
const cacheApi = () => (caches as unknown as { default: CacheApi }).default

const error = (c: Context<Env>, status: 400 | 429 | 503, message: string, headers: Record<string, string> = {}) => {
  c.header('Cache-Control', 'no-store')
  c.header('ETag', undefined)
  return c.json({ error: message }, status, headers)
}

export const badRequest = (c: Context<Env>, message: string) => error(c, 400, message)

/** FNV-1a (32 bits) of the path and query, so each URL of a data version has its own ETag. */
export function hashOf(text: string) {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0')
}

/** Whether this client (by IP) went over the limit; counts this request. Shared by the endpoints and /cari. */
export async function overLimit(c: Context<Env>) {
  const { success } = await c.env.WILAYAH_LIMIT.limit({ key: c.req.header('CF-Connecting-IP') ?? 'unknown' })
  return !success
}

/**
 * Answers a GET with `compute`'s value (null → 404). Limits the client first; then a matching `If-None-Match` is a
 * 304 and a cached answer is served as is. Only 200 and 404 are cached; a missing data build is a 503.
 */
export async function serve(c: Context<Env>, compute: (read: Read) => Promise<unknown | null>): Promise<Response> {
  if (await overLimit(c)) return error(c, 429, 'Terlalu banyak permintaan. Coba lagi sebentar.', { 'Retry-After': String(RETRY_AFTER) })

  const origin = new URL(c.req.url).origin
  const version = (await readJson<{ version: string }>(c.env, origin, 'version.json'))?.version
  if (!version) return error(c, 503, 'Data wilayah belum tersedia.')
  const url = new URL(c.req.url)
  const etag = `"${version}-${hashOf(url.pathname + url.search)}"`
  const headers = { 'Cache-Control': CACHE_CONTROL, ETag: etag }
  // The starter sets `Cache-Control: no-store` on the context for every /api response, and Hono copies the context's
  // headers onto whatever a route returns: replace it there, or every answer would leave as no-store.
  for (const [name, value] of Object.entries(headers)) c.header(name, value)
  if (c.req.header('If-None-Match')?.split(',').some(tag => tag.trim() === etag)) return c.body(null, 304, headers)

  url.searchParams.set('_v', version)
  const key = new Request(url.toString())
  // The Cache API may not work everywhere (local runtimes); a cache that fails must not fail the request.
  const hit = await cacheApi().match(key).catch(() => undefined)
  if (hit) return new Response(hit.body, { status: hit.status, headers: hit.headers })

  let value: unknown | null
  try {
    value = await compute(readerOf(c.env, origin))
  } catch (cause) {
    if (cause instanceof NoData) return error(c, 503, 'Data wilayah belum tersedia.')
    throw cause
  }
  const response = value === null
    ? c.json({ error: 'Tidak ditemukan.' }, 404, headers)
    : c.json(value, 200, headers)
  const stored = response.clone()
  const put = cacheApi().put(key, new Response(stored.body, { status: stored.status, headers: stored.headers })).catch(() => {})
  try { c.executionCtx.waitUntil(put) } catch { await put }
  return response
}
