import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Detail Order. */
export const GET: Handler<Env> = async (c) => {
  const number = c.req.param('number') ?? ''
  const order = number.length <= 40 ? await database(c.env).shopkitGetOrder(number) : null
  return order ? c.json(order) : notFound(c, 'Pesanan')
}
