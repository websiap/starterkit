import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { xml } from '@/features/blog/public/xml'
import { absoluteUrl, setPageHead } from '@/project/page-head'

// The sitemap (SPEC §2, pattern of usecase/donations): exactly the visible posts and pages, and the categories and tags
// that have a visible post. Addresses use the request's origin.
export const GET: Handler<Env> = async (c) => {
  setPageHead(c, { noindex: true })
  const { posts, pages, topics } = await database(c.env).blogSitemap()
  const urls: { loc: string; lastmod?: string }[] = [
    { loc: absoluteUrl(c, '/') },
    ...posts.map((post) => ({ loc: absoluteUrl(c, `/p/${post.slug}`), lastmod: post.updated_at })),
    ...pages.map((page) => ({ loc: absoluteUrl(c, `/${page.slug}`), lastmod: page.updated_at })),
    ...topics.categories.map((topic) => ({ loc: absoluteUrl(c, `/kategori/${topic.slug}`) })),
    ...topics.tags.map((topic) => ({ loc: absoluteUrl(c, `/tag/${topic.slug}`) })),
  ]
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${xml(url.loc)}</loc>${url.lastmod ? `<lastmod>${url.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`),
    '</urlset>',
    '',
  ].join('\n')
  return c.body(body, 200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' })
}
