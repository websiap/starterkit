import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** "Bicara dengan tim": the conversation leaves the AI for the team. 409 `busy` while the AI is still answering. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const result = await database(c.env).feedbackRequestHandoff(context.product.id, context.tokenHash!, id)
  return 'error' in result ? conversationFailed(c, result.error) : c.json(result)
}
