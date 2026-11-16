import type { Handler } from 'hono'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = (c) => {
  const origin = new URL(c.req.url).origin
  return c.text(`User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /admin\nDisallow: /q/\nDisallow: /r/\nSitemap: ${origin}/sitemap.xml\n`)
}
