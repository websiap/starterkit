import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/**
 * Search engines read the store; staff pages, the API, and everything of one buyer are left out. `/feed/` stays open: Google
 * Merchant asks for it, and the feed keeps itself out of search results.
 */
const CLOSED = ['/admin', '/api/', '/akun', '/checkout', '/invoice/', '/keranjang']

export const GET: Handler<Env> = (c) => c.text(['User-agent: *', ...CLOSED.map((path) => `Disallow: ${path}`), '',
  `Sitemap: ${new URL(c.req.url).origin}/sitemap.xml`, ''].join('\n'), 200, { 'Cache-Control': 'public, max-age=3600' })
