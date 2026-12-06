import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { siteTitle } from '@/features/site/title'
import { pageParam, publicCache } from '@/features/blog/public/http'
import { ListPage } from '@/features/blog/public/views'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `/`: visible posts, newest first, paginated. */
export const GET: Handler<Env> = async (c) => {
  const page = pageParam(c)
  if (page === null) return c.notFound()
  const list = await database(c.env).blogPublicPosts(page)
  if (page > list.pages) return c.notFound()
  const settings = c.get('publicSettings')
  setPageHead(c, {
    title: page > 1 ? `Halaman ${page}` : undefined,
    description: settings?.['blog.tagline'] || `Tulisan terbaru dari ${siteTitle(settings)}.`,
    canonical: absoluteUrl(c, page > 1 ? `/?halaman=${page}` : '/'),
  })
  publicCache(c)
  return c.render(<ListPage list={list} path="/" settings={settings} />)
}
