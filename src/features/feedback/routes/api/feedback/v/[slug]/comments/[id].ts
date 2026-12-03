import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCommentBody } from '@/features/feedback/contract'
import { bad, idParam, invalidId, postFailed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `{ body }`: the author's change, within 15 minutes and before anyone replied. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const parsed = parseCommentBody(await jsonInput(c))
  if ('error' in parsed) return bad(c, parsed.error)
  const result = await database(c.env).feedbackUpdateComment(context.product.id, { kind: 'visitor', tokenHash: context.tokenHash!, source: 'portal' }, id, parsed.body)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const result = await database(c.env).feedbackDeleteComment(context.product.id, { kind: 'visitor', tokenHash: context.tokenHash!, source: 'portal' }, id)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
