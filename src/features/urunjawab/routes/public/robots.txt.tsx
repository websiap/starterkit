import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** Search engines read the questions; the app, the API, and pages without content of their own are left out. */
export const GET: Handler<Env> = c => c.text(['User-agent: *', ...['/app', '/admin', '/api/', '/login', '/tanya', '/cari'].map(path => `Disallow: ${path}`), '',
  `Sitemap: ${new URL(c.req.url).origin}/sitemap.xml`, ''].join('\n'), 200, { 'Cache-Control': 'public, max-age=3600' })
