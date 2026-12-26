import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sitemapCopy } from '@/features/shopkit/sitemap-copy'
import { xml } from '@/features/shopkit/xml'

/** The public store for search engines (sitemap.ts). A store on two domains answers each with its own addresses. */
export const GET: Handler<Env> = async (c) => {
  const entries = await sitemapCopy(() => database(c.env).shopkitSitemap())
  const { origin } = new URL(c.req.url)
  const urls = entries.map(({ path, at }) => `<url><loc>${xml(origin + path)}</loc>${at === null ? '' : `<lastmod>${new Date(at).toISOString().slice(0, 10)}</lastmod>`}</url>`)
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`, 200,
    { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
}
