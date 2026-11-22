import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { absoluteUrl, setPageHead } from '@/project/page-head'

// robots.txt (PLAN phase 8 item 3): the public pages may be indexed, and everything that belongs to somebody — the app,
// the admin, an invoice, a receipt, an embed — may not. The sitemap is named so a crawler finds the campaigns without
// guessing slugs.
export const GET: Handler<Env> = async (c) => {
  setPageHead(c, { noindex: true })
  const lines = [
    'User-agent: *',
    'Allow: /$',
    'Allow: /k/',
    'Disallow: /app',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /invoice/',
    'Disallow: /kuitansi/',
    'Disallow: /embed/',
    '',
    `Sitemap: ${absoluteUrl(c, '/sitemap.xml')}`,
    '',
  ].join('\n')
  return c.body(lines, 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' })
}
