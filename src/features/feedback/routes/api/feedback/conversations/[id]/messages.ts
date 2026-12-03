import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseStaffMessage } from '@/features/feedback/contract'
import { conversationFailed, idParam, invalid, invalidId } from '@/features/feedback/http'

/** `{ body, clientId, internal? }`: a reply to the visitor, or an internal note. A retry returns the saved message. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const parsed = parseStaffMessage(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const message = await database(c.env).feedbackStaffReply(c.get('user').id, id, parsed.input)
  return 'error' in message ? conversationFailed(c, message.error) : c.json(message, 201)
}
