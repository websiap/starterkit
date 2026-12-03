import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseSnooze } from '@/features/feedback/contract'
import { bad, conversationFailed, idParam, invalidId } from '@/features/feedback/http'

/** `{ until }`: snoozes the conversation (Ditunda) until that time; it then waits for a reply again. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const parsed = parseSnooze(await jsonInput(c))
  if ('error' in parsed) return bad(c, parsed.error)
  const item = await database(c.env).feedbackSnoozeConversation(id, parsed.until)
  return 'error' in item ? conversationFailed(c, item.error) : c.json(item)
}
