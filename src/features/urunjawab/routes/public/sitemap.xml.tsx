import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { questionPath } from '../../contract'

// Every published question and tag in use (the approach of `usecase/blog`). Slugs are ASCII, so nothing needs escaping.
export const GET: Handler<Env> = async c => {
  const { questions, tags } = await database(c.env).urunjawabSitemap()
  const { origin } = new URL(c.req.url)
  const url = (path: string, lastmod?: string) => `<url><loc>${origin}${path}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ''}</url>`
  const lines = [url('/'), url('/tag'), ...tags.map(slug => url(`/tag/${slug}`)), ...questions.map(question => url(questionPath(question), question.updated_at))]
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`, 200,
    { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
}
