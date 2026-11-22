// Indonesian administrative regions through the wilayah.id API (INVENTORY 9.9): a thin cached proxy. The browser
// never calls the third party (wilayah.id sends no CORS headers, checked 2026-11-22), and a saved profile keeps code
// and name, so a later data revision cannot break it. Runs in the Worker, outside the Durable Object: reference data
// involves no database. The data is static (a Kepmendagri revision every year or so), so two cache layers pay off:
// the isolate's memory and the Cache API. When the upstream is down, the answer is 'unavailable' and the address form
// stays usable through its free-text field.

export type RegionItem = { code: string; name: string }

export type WilayahQuery = { kind: 'provinces' | 'regencies' | 'districts' | 'villages'; code: string | null }

const UPSTREAM = 'https://wilayah.id/api'
const TIMEOUT_MS = 5000
const MEMORY_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_TTL_S = 7 * 24 * 60 * 60

/** The four list shapes. A province list takes no code; the others take their parent's code. Pure. */
const SHAPES: Record<WilayahQuery['kind'], RegExp | null> = {
  provinces: null,
  regencies: /^\d{2}$/,
  districts: /^\d{2}\.\d{2}$/,
  villages: /^\d{2}\.\d{2}\.\d{2}$/,
}

/** Anything outside the four shapes is a client bug, not an upstream problem. Pure. */
export function wilayahQuery(segments: string[]): WilayahQuery | null {
  if (segments.length !== 1 && segments.length !== 2) return null
  const [kind, code = ''] = segments
  if (!(kind in SHAPES)) return null
  const pattern = SHAPES[kind as WilayahQuery['kind']]
  if (pattern ? !pattern.test(code) : code !== '') return null
  return { kind: kind as WilayahQuery['kind'], code: pattern ? code : null }
}

/** Checks one upstream entry; a malformed list is treated like an outage, never shown to the browser. */
function parse(body: string): RegionItem[] | null {
  try {
    const parsed = JSON.parse(body) as { data?: unknown }
    if (!Array.isArray(parsed.data)) return null
    const items: RegionItem[] = []
    for (const entry of parsed.data) {
      if (!entry || typeof entry !== 'object') return null
      const { code, name } = entry as Record<string, unknown>
      if (typeof code !== 'string' || !/^\d{2}(\.\d{2,4}){0,3}$/.test(code)) return null
      if (typeof name !== 'string' || !name.trim() || name.length > 120) return null
      items.push({ code, name: name.trim() })
    }
    return items
  } catch {
    return null
  }
}

const memory = new Map<string, { body: string; until: number }>()

// The DOM lib and @cloudflare/workers-types both declare `CacheStorage`; with skipLibCheck the DOM interface wins and
// hides the Workers' `default` cache. The two methods used here exist in both readings.
type CacheApi = { match(key: URL): Promise<Response | undefined>; put(key: URL, response: Response): Promise<void> }
export const cacheApi = caches as unknown as CacheApi

/** One list: memory, then the Cache API, then the upstream. `load` exists for tests. */
export async function wilayahList(query: WilayahQuery, cacheKey: URL,
  load: (path: string) => Promise<string | null> = upstream): Promise<{ data: RegionItem[] } | 'unavailable'> {
  const path = query.code ? `${query.kind}/${query.code}` : query.kind
  const remembered = memory.get(path)
  if (remembered && remembered.until > Date.now()) return { data: JSON.parse(remembered.body) as RegionItem[] }
  // The Cache API is unimplemented in some local runtimes; a cache that cannot work must not fail the request.
  let hit: Response | undefined | null = null
  try { hit = await cacheApi.match(cacheKey) } catch { hit = null }
  if (hit) {
    const data = parse(await hit.text())
    if (data) {
      const body = JSON.stringify(data)
      memory.set(path, { body, until: Date.now() + MEMORY_TTL_MS })
      return { data }
    }
  }
  const body = await load(`${path}.json`).catch(() => null)
  if (body === null) return 'unavailable'
  const data = parse(body)
  if (!data) return 'unavailable'
  const stored = JSON.stringify(data)
  memory.set(path, { body: stored, until: Date.now() + MEMORY_TTL_MS })
  // A cache write may fail (it is a no-op on some hosts); that must not fail the request.
  try { void cacheApi.put(cacheKey, new Response(stored, {
    headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_TTL_S}` },
  })) } catch { /* no cache here */ }
  return { data }
}

/** The upstream call: one small static JSON, or null on any failure. */
async function upstream(path: string): Promise<string | null> {
  try {
    const response = await fetch(`${UPSTREAM}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!response.ok) return null
    return await response.text()
  } catch {
    return null
  }
}

/** The shared handler of the four region routes; the routes only name their level. Kept loose so this module stays
 *  free of Hono. */
export function wilayahHandler(kind: WilayahQuery['kind']): (c: {
  req: { param(name: string): string | undefined; url: string }
  json: (body: unknown, status?: number) => Response
}) => Promise<Response> {
  return async (c) => {
    const code = kind === 'provinces' ? undefined : c.req.param('code')
    const query = wilayahQuery(code === undefined ? [kind] : [kind, code])
    if (!query) return c.json({ error: 'Permintaan tidak valid.' }, 400)
    const result = await wilayahList(query, new URL(c.req.url))
    if (result === 'unavailable') return c.json({ error: 'Layanan wilayah sedang tidak tersedia. Alamat tetap bisa ditulis langsung.' }, 503)
    return c.json(result)
  }
}
