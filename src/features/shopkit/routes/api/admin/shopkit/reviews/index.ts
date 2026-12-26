import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Produk > Ulasan: `status`, `rating`, `product`, paging. */
export const GET: Handler<Env> = async (c) => {
  const list = await database(c.env).shopkitListReviews(new URL(c.req.url).search)
  return list ? c.json(list) : notFound(c, 'Ulasan')
}
