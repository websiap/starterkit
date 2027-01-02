import type { Handler } from 'hono'
import type { Env } from '@/server/types'

export const publicSettings = false

export const GET: Handler<Env> = (c) => c.text(`User-agent: *
Disallow: /admin
Disallow: /app
Disallow: /api/

Sitemap: ${new URL(c.req.url).origin}/sitemap.xml
`, 200, { 'Cache-Control': 'public, max-age=3600' })
