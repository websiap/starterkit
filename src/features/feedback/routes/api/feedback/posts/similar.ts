import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { POST_LIMITS } from '@/features/feedback/contract'
import { positiveId, productMissing } from '@/features/feedback/http'

/** `?productId&q=`: up to 5 posts like `q`, private boards included (the merge picker, a new staff post). */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  if (productId === null) return productMissing(c)
  const q = (c.req.query('q') ?? '').trim().slice(0, POST_LIMITS.title)
  return c.json(q ? await database(c.env).feedbackSimilarPosts(productId, q, 'staff') : [])
}
