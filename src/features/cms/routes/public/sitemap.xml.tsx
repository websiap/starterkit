import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { cachedDocument, xml } from '@/features/cms/pages/document'
import { database } from '@/server/db'

export const publicSettings = false

// Every published page search engines may see, with the address this request came to (SPEC §7.3).
export const GET: Handler<Env> = (c) => cachedDocument(c, 'application/xml', '', async () => {
  const origin = new URL(c.req.url).origin
  const urls = await database(c.env).cmsSitemap()
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => `<url><loc>${xml(origin + url.path)}</loc>${url.updatedAt ? `<lastmod>${xml(url.updatedAt)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`
})
