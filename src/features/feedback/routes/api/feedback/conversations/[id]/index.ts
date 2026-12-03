import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId, positiveId } from '@/features/feedback/http'

/** `?after=<seq>`: a conversation with its visitor panel and messages (internal notes included). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const thread = await database(c.env).feedbackConversation(id, positiveId(c.req.query('after')) ?? 0)
  return thread ? c.json(thread) : conversationFailed(c, 'missing')
}
