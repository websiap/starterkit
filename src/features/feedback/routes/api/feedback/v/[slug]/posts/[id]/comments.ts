import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCommentInput } from '@/features/feedback/contract'
import { VISITOR_LIMITS, idParam, invalid, invalidId, postFailed, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `{ body, parentId? }`: a visitor's comment or reply. Internal notes are staff only. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const parsed = parseCommentInput(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  if (parsed.input.internal) return postFailed(c, 'missing')
  if (!await visitorAllowed(c, context.product.id, context.tokenHash!, 'comment', ...VISITOR_LIMITS.comment)) return tooMany(c)
  const comment = await database(c.env).feedbackAddComment(context.product.id, { kind: 'visitor', tokenHash: context.tokenHash!, source: 'portal' }, id, parsed.input)
  return 'error' in comment ? postFailed(c, comment.error) : c.json(comment, 201)
}
