import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { absoluteUrl, setPageHead } from '@/project/page-head'

// robots.txt (pattern of usecase/donations): the public site may be indexed; the app, the admin, the API, previews,
// and search results may not. Names the sitemap.
export const GET: Handler<Env> = async (c) => {
  setPageHead(c, { noindex: true })
  const lines = [
    'User-agent: *',
    'Disallow: /app',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /pratinjau/',
    'Disallow: /cari',
    '',
    `Sitemap: ${absoluteUrl(c, '/sitemap.xml')}`,
    '',
  ].join('\n')
  return c.body(lines, 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' })
}
