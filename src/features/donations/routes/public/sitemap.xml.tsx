import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { absoluteUrl, setPageHead } from '@/project/page-head'

// The public sitemap (PLAN phase 8 item 3): the listing and one address per public campaign — published, listed, in a
// public category, exactly what the listing would show. An unlisted campaign is deliberately absent: its link is for
// the people who were given it, and a sitemap is the opposite of that. The XML holds no donor, no invoice and no token.
//
// The address of a page comes from the request's own origin, so the same code answers the preview and the real site
// and nothing has to be configured twice.
export const GET: Handler<Env> = async (c) => {
  setPageHead(c, { noindex: true })
  const cards = await database(c.env).donationsPublicList()
  const urls = [
    { loc: absoluteUrl(c, '/'), priority: '1.0' },
    ...cards.map(card => ({ loc: absoluteUrl(c, `/k/${card.slug}`), priority: '0.8' })),
  ]
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(url => `  <url><loc>${xml(url.loc)}</loc><priority>${url.priority}</priority></url>`),
    '</urlset>',
    '',
  ].join('\n')
  return c.body(body, 200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' })
}

/** Escapes the five XML entities. Slugs are already URL-safe, but an origin may carry characters that are not. */
const xml = (text: string): string => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')
