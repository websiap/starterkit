import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { baseUrl } from '@/features/lms/site/Document'
import { lessonPath } from '@/features/lms/site/parts'
import { database } from '@/server/db'

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** The catalog, then each published course and its lessons. Drafts never appear. */
export const GET: Handler<Env> = async (c) => {
  const base = baseUrl(c)
  const courses = await database(c.env).lmsSitemap()
  const url = (path: string, lastmod?: string) => `  <url><loc>${xml(`${base}${path}`)}</loc>${lastmod ? `<lastmod>${xml(lastmod.slice(0, 10))}</lastmod>` : ''}</url>`
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    url('/'),
    ...courses.flatMap((course) => [url(`/courses/${course.slug}`, course.updated_at), ...course.lessons.map((lesson) => url(lessonPath(course.slug, lesson)))]),
    '</urlset>',
    '',
  ].join('\n')
  return c.body(body, 200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=300' })
}
