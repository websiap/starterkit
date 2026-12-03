import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { portalPath } from '@/features/feedback/portal/format'

const escapeXml = (value: string) => value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char]!)
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Each live product's portal, roadmap, help center, changelog, and their public pages. */
export const GET: Handler<Env> = async (c) => {
  const origin = new URL(c.req.url).origin
  const url = (path: string, updated: number) => `<url><loc>${escapeXml(origin + path)}</loc><lastmod>${day(updated)}</lastmod></url>`
  const entries = (await database(c.env).feedbackSitemap()).flatMap(product => [
    url(portalPath(product.slug), product.updated_at),
    url(portalPath(product.slug, '/roadmap'), product.updated_at),
    url(portalPath(product.slug, '/bantuan'), product.updated_at),
    url(portalPath(product.slug, '/rilis'), product.updated_at),
    ...product.pages.map(page => url(portalPath(product.slug, page.path), page.updated_at)),
  ])
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>\n`, 200, { 'Content-Type': 'application/xml; charset=utf-8' })
}
