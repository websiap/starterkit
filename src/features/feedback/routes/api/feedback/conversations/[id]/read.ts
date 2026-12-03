import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId } from '@/features/feedback/http'

/** The team read the conversation (one mark for everyone). */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const result = await database(c.env).feedbackMarkStaffRead(id)
  return result ? c.json(result) : conversationFailed(c, 'missing')
}
