import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId, positiveId, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `?after=<seq>`: one of the visitor's conversations with its messages after `seq` (all without it). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const thread = await database(c.env).feedbackVisitorThread(context.product.id, context.tokenHash, id, positiveId(c.req.query('after')) ?? 0)
  return thread ? c.json(thread) : conversationFailed(c, 'missing')
}
