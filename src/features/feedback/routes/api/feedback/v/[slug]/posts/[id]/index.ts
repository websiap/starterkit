import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseOwnPostPatch } from '@/features/feedback/contract'
import { idParam, invalid, invalidId, postFailed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** One public post with its comments, as this visitor sees it (`voted`, `editable`, `mine`). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const post = await database(c.env).feedbackPost(context.product.id, { id }, { kind: 'public', tokenHash: context.tokenHash })
  return post ? c.json(post) : postFailed(c, 'missing')
}

/** `{ title, body }`: the author's change, within 15 minutes and before anyone else voted or commented. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const parsed = parseOwnPostPatch(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const post = await database(c.env).feedbackUpdateOwnPost(context.product.id, context.tokenHash!, id, parsed.patch)
  return 'error' in post ? postFailed(c, post.error) : c.json(post)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const result = await database(c.env).feedbackDeleteOwnPost(context.product.id, context.tokenHash!, id)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
