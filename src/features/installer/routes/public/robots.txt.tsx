import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { absoluteUrl } from '@/project/page-head'

// Crawlers may read the public pages and their pictures, not the app, the admin area, or the API.
export const GET: Handler<Env> = c => c.body(['User-agent: *', 'Allow: /api/media/', 'Disallow: /app$', 'Disallow: /app/', 'Disallow: /admin', 'Disallow: /api/', '', `Sitemap: ${absoluteUrl(c, '/sitemap.xml')}`, ''].join('\n'),
  200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
