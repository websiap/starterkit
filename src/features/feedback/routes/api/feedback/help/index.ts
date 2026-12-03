import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId, productMissing } from '@/features/feedback/http'

/** `?productId=`: the product's collections and their articles (no bodies), drafts and private collections included. */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  const center = productId === null ? null : await database(c.env).feedbackHelpCenter(productId)
  return center ? c.json(center) : productMissing(c)
}
