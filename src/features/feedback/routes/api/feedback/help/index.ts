import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { HELP_LIMITS } from '@/features/feedback/contract'
import { positiveId, productMissing } from '@/features/feedback/http'

/**
 * `?productId=`: the product's collections and their articles (no bodies), drafts and private collections included.
 * With `q`: `{ hits }`, every article matching it, best first (the Inbox's "Sisipkan artikel").
 */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  const q = (c.req.query('q') ?? '').trim().slice(0, HELP_LIMITS.query)
  if (q && productId !== null) return c.json({ hits: await database(c.env).feedbackSearchHelp(productId, q, 'staff') })
  const center = productId === null ? null : await database(c.env).feedbackHelpCenter(productId)
  return center ? c.json(center) : productMissing(c)
}
