import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { helpFailed, idParam, invalidId, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** One published article; `helpful` is this visitor's own answer (null without a token or an answer). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const article = await database(c.env).feedbackArticle(context.product.id, { id }, 'public', context.tokenHash)
  return article ? c.json(article) : helpFailed(c, 'missing')
}
