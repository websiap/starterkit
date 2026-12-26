import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { renderReviews } from '@/features/kios/site/render'

/** "Lihat semua ulasan" of a product: `?sebelum=<id>` for the next page. */
export const GET: Handler<Env> = (c) => {
  const code = c.req.param('code') ?? ''
  return renderReviews(c, /^[a-z0-9]{12}$/.test(code) ? code : '000000000000')
}
