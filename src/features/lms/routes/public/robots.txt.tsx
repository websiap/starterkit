import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { baseUrl } from '@/features/lms/site/Document'

/** Public pages may be indexed; the app, the admin, the API and the account screens may not. */
export const GET: Handler<Env> = (c) => c.body([
  'User-agent: *',
  'Disallow: /app',
  'Disallow: /admin',
  'Disallow: /api/',
  'Disallow: /login',
  'Disallow: /signup',
  'Disallow: /setup',
  'Disallow: /password',
  '',
  `Sitemap: ${baseUrl(c)}/sitemap.xml`,
  '',
].join('\n'), 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' })
