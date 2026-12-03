import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** Every portal may be indexed; the staff app and the API may not. */
export const GET: Handler<Env> = (c) => {
  const origin = new URL(c.req.url).origin
  return c.text(`User-agent: *\nDisallow: /app\nDisallow: /admin\nDisallow: /api/\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`)
}
