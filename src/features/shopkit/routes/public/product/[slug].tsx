import type { Handler } from 'hono'
import type { Env } from '@/server/types'

/** Old Berdu product links (`/product/:slug`), kept working after a move. */
export const GET: Handler<Env> = (c) => c.redirect(`/produk/${encodeURIComponent(c.req.param('slug') ?? '')}`, 301)
