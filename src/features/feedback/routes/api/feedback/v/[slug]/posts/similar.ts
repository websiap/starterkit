import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { POST_LIMITS } from '@/features/feedback/contract'
import { allowed, tooMany, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `?q=`: up to 5 public posts like the title being typed ("Mungkin sudah ada"). Limited per IP. */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const q = (c.req.query('q') ?? '').trim().slice(0, POST_LIMITS.title)
  if (!q) return c.json([])
  if (!await allowed(c, context.product.id, 'similar', 120, 60 * 1000)) return tooMany(c)
  return c.json(await database(c.env).feedbackSimilarPosts(context.product.id, q, 'public'))
}
