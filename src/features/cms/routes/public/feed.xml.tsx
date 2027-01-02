import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { cachedDocument, xml } from '@/features/cms/pages/document'
import { siteTitle } from '@/features/site/title'
import { database } from '@/server/db'

// RSS 2.0 of the newest published articles (SPEC §7.3).
export const GET: Handler<Env> = (c) => {
  const title = siteTitle(c.get('publicSettings'))
  return cachedDocument(c, 'application/rss+xml', title, async () => {
    const origin = new URL(c.req.url).origin
    const items = await database(c.env).cmsFeed()
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(title)}</title>
<link>${xml(origin)}/</link>
<description>${xml(`Artikel terbaru dari ${title}`)}</description>
<language>id</language>
<atom:link href="${xml(origin)}/feed.xml" rel="self" type="application/rss+xml"/>
${items.map(item => `<item>
<title>${xml(item.title)}</title>
<link>${xml(origin + item.path)}</link>
<guid>${xml(origin + item.path)}</guid>
<pubDate>${new Date(item.publishedAt).toUTCString()}</pubDate>
<description>${xml(item.description)}</description>
</item>`).join('\n')}
</channel>
</rss>
`
  })
}
