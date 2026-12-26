import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/**
 * `/feed/<token>.xml`: the product feed for Google Merchant and other catalogs (feeds.ts). The Durable Object hands over
 * the finished file, so a large one costs this request almost no CPU. The address is a secret: kept in no shared cache,
 * and out of search results.
 */
export const GET: Handler<Env> = async (c) => {
  const token = /^([0-9a-f]{32})\.xml$/.exec(c.req.param('file') ?? '')?.[1]
  const file = token ? await database(c.env).shopkitFeedFile(token, new URL(c.req.url).origin) : null
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
  if (!file) return c.text('Tidak ditemukan.', 404)
  return c.body(file as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/xml; charset=utf-8' })
}
