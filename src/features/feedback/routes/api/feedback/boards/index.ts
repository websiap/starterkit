import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId, productMissing } from '@/features/feedback/http'

/** `?productId=`: the product's boards in order, private ones included (staff see them). */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  const boards = productId === null ? null : await database(c.env).feedbackBoards(productId)
  return boards ? c.json(boards) : productMissing(c)
}
