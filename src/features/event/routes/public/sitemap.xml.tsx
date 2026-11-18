import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** The organizer page and every live event. */
export const GET: Handler<Env> = async (c) => {
  const origin = new URL(c.req.url).origin
  const events = await database(c.env).eventSitemap()
  const urls = [`<url><loc>${origin}/</loc></url>`, ...events.map((e) => `<url><loc>${escape(`${origin}/acara/${e.slug}`)}</loc><lastmod>${e.updated_at.slice(0, 10)}</lastmod></url>`)]
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`, 200, { 'Content-Type': 'application/xml; charset=utf-8' })
}
