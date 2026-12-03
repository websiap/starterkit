import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId } from '@/features/feedback/http'

/** Closes the conversation (Selesai). The visitor writing again opens it. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const item = await database(c.env).feedbackCloseConversation(id)
  return 'error' in item ? conversationFailed(c, item.error) : c.json(item)
}
