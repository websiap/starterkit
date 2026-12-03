import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { POST_LIMITS } from '@/features/feedback/contract'
import { positiveId, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `?ids=1,2,3`: which of these posts this visitor voted on (pages are the same for everyone; the browser asks this). */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const ids = (c.req.query('ids') ?? '').split(',').map(positiveId).filter((id): id is number => id !== null).slice(0, POST_LIMITS.page * 4)
  if (!context.tokenHash || !ids.length) return c.json([])
  return c.json(await database(c.env).feedbackVotedIds(context.product.id, context.tokenHash, ids))
}
