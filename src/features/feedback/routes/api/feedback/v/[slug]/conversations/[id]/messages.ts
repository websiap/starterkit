import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseMessageInput } from '@/features/feedback/contract'
import { VISITOR_LIMITS, agentStream, aiOn, conversationFailed, idParam, invalid, invalidId, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `{ body, clientId }`: the visitor's next message. A retry with the same `clientId` returns the saved message.
 * When the AI answers, the answer is an event stream (`message`, then the turn's events) instead of JSON. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const parsed = parseMessageInput(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const { product, tokenHash } = context
  if (!await visitorAllowed(c, product.id, tokenHash!, 'message', ...VISITOR_LIMITS.message)) return tooMany(c)
  const added = await database(c.env).feedbackAddVisitorMessage(product.id, tokenHash!, id, parsed.input, await aiOn(c, product))
  if ('error' in added) return conversationFailed(c, added.error)
  const { message, runId } = added
  return runId === null ? c.json(message, 201) : agentStream(c, id, runId, { t: 'message', message })
}
