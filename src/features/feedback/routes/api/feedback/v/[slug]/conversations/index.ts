import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseStartInput } from '@/features/feedback/contract'
import { VISITOR_LIMITS, conversationFailed, invalid, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** The visitor's conversations in this product, newest first (none without a token). */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  return c.json(await database(c.env).feedbackVisitorConversations(context.product.id, context.tokenHash))
}

/** `{ body, clientId, pageUrl?, pageTitle? }`: a new conversation. A retry with the same `clientId` returns the first. */
export const POST: Handler<Env> = async (c) => {
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const parsed = parseStartInput(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const { product, tokenHash } = context
  if (!await visitorAllowed(c, product.id, tokenHash!, 'conversation', ...VISITOR_LIMITS.conversation)) return tooMany(c)
  const thread = await database(c.env).feedbackStartConversation(product.id, tokenHash!, parsed.input)
  return 'error' in thread ? conversationFailed(c, thread.error) : c.json(thread, 201)
}
