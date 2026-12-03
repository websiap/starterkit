import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { visitorContext } from '@/features/feedback/http'
import { signTicket } from '@/features/feedback/sso'

export const access = 'public'

/** A 60-second ticket for the widget's WebSocket (browsers cannot send the token header on one). */
export const POST: Handler<Env> = async (c) => {
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const visitorId = await database(c.env).feedbackVisitorId(context.product.id, context.tokenHash!)
  if (visitorId === null) return c.json({ error: 'Belum ada percakapan.' }, 404)
  return c.json({ ticket: await signTicket(c.env, context.product.id, visitorId) })
}
