import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { renderMarkdown } from '@/features/blog/markdown'
import { xml } from '@/features/blog/public/xml'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `]]>` cannot appear inside CDATA: split it across two sections. */
const cdata = (text: string) => `<![CDATA[${text.replaceAll(']]>', ']]]]><![CDATA[>')}]]>`

/**
 * `/feed.xml` (SPEC §2): RSS 2.0 with the 20 newest visible posts, each with its excerpt and its full rendered body,
 * links and images made absolute with the request's origin.
 */
export const GET: Handler<Env> = async (c) => {
  setPageHead(c, { noindex: true })
  const settings = c.get('publicSettings')
  const posts = await database(c.env).blogFeedPosts()
  const origin = new URL(c.req.url).origin
  const title = siteTitle(settings)
  const items = posts.map((post) => {
    const link = absoluteUrl(c, `/p/${post.slug}`)
    const cover = post.cover_id ? `<p><img src="${xml(absoluteUrl(c, `/media/${post.cover_id}`))}" alt="${xml(post.cover_alt)}" /></p>` : ''
    return [
      '    <item>',
      `      <title>${xml(post.title)}</title>`,
      `      <link>${xml(link)}</link>`,
      `      <guid isPermaLink="true">${xml(link)}</guid>`,
      `      <pubDate>${new Date(post.published_at).toUTCString()}</pubDate>`,
      ...(post.category_name ? [`      <category>${xml(post.category_name)}</category>`] : []),
      `      <description>${xml(post.summary)}</description>`,
      `      <content:encoded>${cdata(cover + renderMarkdown(post.body, { origin }))}</content:encoded>`,
      '    </item>',
    ].join('\n')
  })
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${xml(title)}</title>`,
    `    <link>${xml(absoluteUrl(c, '/'))}</link>`,
    `    <atom:link href="${xml(absoluteUrl(c, '/feed.xml'))}" rel="self" type="application/rss+xml" />`,
    `    <description>${xml(settings?.['blog.tagline'] || `Tulisan terbaru dari ${title}.`)}</description>`,
    '    <language>id</language>',
    ...(posts[0] ? [`    <lastBuildDate>${new Date(posts[0].published_at).toUTCString()}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
  return c.body(body, 200, { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=300' })
}
