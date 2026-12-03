import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { conversationFailed, idParam, invalidId } from '@/features/feedback/http'

/** "Ambil alih": the AI stops and the conversation is the caller's. `{ pending: true }` until a running turn ends. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const result = await database(c.env).feedbackTakeover(c.get('user').id, id)
  return 'error' in result ? conversationFailed(c, result.error) : c.json(result)
}
