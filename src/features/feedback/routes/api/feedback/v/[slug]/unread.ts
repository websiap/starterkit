import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** Messages the visitor has not read, over all their conversations: the hidden widget asks every 60 seconds. */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  return c.json(await database(c.env).feedbackVisitorUnread(context.product.id, context.tokenHash))
}
