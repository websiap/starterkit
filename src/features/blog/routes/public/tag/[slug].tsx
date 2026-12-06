import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { pageParam, publicCache } from '@/features/blog/public/http'
import { ListPage } from '@/features/blog/public/views'
import { absoluteUrl, setPageHead } from '@/project/page-head'

/** `/tag/:slug`: posts of a tag. 404 without a visible post. */
export const GET: Handler<Env> = async (c) => {
  const page = pageParam(c)
  if (page === null) return c.notFound()
  const found = await database(c.env).blogPublicTag(c.req.param('slug') ?? '', page)
  if (!found || page > found.list.pages) return c.notFound()
  const { topic, list } = found
  const path = `/tag/${topic.slug}`
  setPageHead(c, {
    title: page > 1 ? `${topic.name} (halaman ${page})` : topic.name,
    description: topic.description || `Artikel dengan tag ${topic.name}.`,
    canonical: absoluteUrl(c, page > 1 ? `${path}?halaman=${page}` : path),
  })
  publicCache(c)
  return c.render(<ListPage kicker="Tag" heading={`#${topic.name}`} intro={topic.description || undefined} list={list} path={path} settings={c.get('publicSettings')} />)
}
