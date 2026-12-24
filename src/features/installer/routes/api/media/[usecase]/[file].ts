import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { USECASE } from '../../../../contract'

// GET /api/media/:usecase/:file: a picture an admin uploaded, by the random name it got. Public. A name never gets other
// content, so browsers and Cloudflare's cache may keep it for good, and no visit asks the database.
export const access = 'public'

const FILE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:png|jpg|webp)$/

export const GET: Handler<Env> = async c => {
  const { usecase = '', file = '' } = c.req.param()
  const missing = () => c.json({ error: 'Gambar tidak ditemukan.' }, 404)
  if (!USECASE.test(usecase) || !FILE.test(file)) return missing()
  // The DOM types, loaded for the client code, do not know Cloudflare's `caches.default`. Without the query: it changes nothing.
  const cache = (caches as unknown as { default: Cache }).default
  const cacheKey = new URL(c.req.path, c.req.url).href
  const kept = await cache.match(cacheKey)
  if (kept) return new Response(kept.body, kept)
  const object = await c.env.RELEASES.get(`_media/${usecase}/${file}`)
  if (!object) return missing()
  const response = new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
  c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()))
  return response
}
