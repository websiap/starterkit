import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { HELP_LIMITS } from '@/features/feedback/contract'
import { allowed, productMissing, tooMany, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `?q=`: published articles matching the search, one hit per article, best first; without `q`, the public collections. */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const db = database(c.env)
  const q = (c.req.query('q') ?? '').trim().slice(0, HELP_LIMITS.query)
  if (!q) {
    const collections = await db.feedbackPublicHelp(context.product.id)
    return collections ? c.json({ collections }) : productMissing(c)
  }
  if (!await allowed(c, context.product.id, 'help-search', 120, 60 * 1000)) return tooMany(c)
  return c.json({ hits: await db.feedbackSearchHelp(context.product.id, q, 'public') })
}
