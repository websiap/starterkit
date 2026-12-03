import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { VISITOR_LIMITS, bad, helpFailed, idParam, invalidId, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `{ helpful }`: this visitor's answer to "Apakah ini membantu?"; a new answer replaces the old one. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const body = await jsonInput(c)
  if (typeof body?.helpful !== 'boolean') return bad(c, 'Jawaban harus ya atau tidak.')
  if (!await visitorAllowed(c, context.product.id, context.tokenHash!, 'helpful', ...VISITOR_LIMITS.helpful)) return tooMany(c)
  const result = await database(c.env).feedbackAnswerHelpful(context.product.id, context.tokenHash!, id, body.helpful as boolean)
  return 'error' in result ? helpFailed(c, result.error) : c.json(result)
}
