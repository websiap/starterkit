import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { VISITOR_LIMITS, idParam, invalidId, postFailed, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** Toggles this visitor's vote (on the root when the post was merged). Answers `{ voted, vote_count }`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  if (!await visitorAllowed(c, context.product.id, context.tokenHash!, 'vote', ...VISITOR_LIMITS.vote)) return tooMany(c)
  const result = await database(c.env).feedbackToggleVote(context.product.id, context.tokenHash!, id)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
