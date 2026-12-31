import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** Old Berdu product links (`/product/:slug`), kept working after a move (preserving query params like affiliate links). */
export const GET: Handler<Env> = (c) => {
  const search = new URL(c.req.url).search
  return c.redirect(`/produk/${encodeURIComponent(c.req.param('slug') ?? '')}${search}`, 301)
}
