import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad, conversationFailed, idParam, invalidId, positiveId, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `{ seq }`: the visitor read their conversation up to `seq`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const seq = positiveId((await jsonInput(c))?.seq)
  if (seq === null) return bad(c, 'Urutan pesan tidak valid.')
  const result = await database(c.env).feedbackMarkVisitorRead(context.product.id, context.tokenHash!, id, seq)
  return result ? c.json(result) : conversationFailed(c, 'missing')
}
