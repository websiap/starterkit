import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Duplikat: a new draft from this order; answers the draft's number and how many items were left out. */
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitDuplicateOrder(c.get('user').id, c.req.param('number') ?? '')
  return result ? c.json(result, 201) : notFound(c, 'Pesanan')
}
