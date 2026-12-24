import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { absoluteUrl } from '@/project/page-head'
import { publicPaths } from '../../landing/page'

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The public pages that exist now. No hidden app, and no page an admin has not filled in.
export const GET: Handler<Env> = async c => {
  const urls = (await publicPaths(c)).map(path => `  <url><loc>${xml(absoluteUrl(c, path))}</loc></url>`)
  return c.body(['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n'),
    200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' })
}
