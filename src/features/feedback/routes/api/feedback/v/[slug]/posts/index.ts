import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parsePostInput, parsePostQuery } from '@/features/feedback/contract'
import { VISITOR_LIMITS, bad, invalid, postFailed, productMissing, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'

export const access = 'public'

/** `?board&status&sort&q&cursor`: root posts on the product's public boards, pinned first. */
export const GET: Handler<Env> = async (c) => {
  const context = await visitorContext(c, false)
  if (context instanceof Response) return context
  const query = parsePostQuery(c.req.query())
  if ('error' in query) return bad(c, query.error)
  const page = await database(c.env).feedbackPosts(context.product.id, query, { kind: 'public', tokenHash: context.tokenHash })
  return page ? c.json(page) : productMissing(c)
}

/** `{ boardId, title, body, source? }` (`source` is `widget` from the widget, else the portal). The author votes for it. */
export const POST: Handler<Env> = async (c) => {
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const body = await jsonInput(c)
  const parsed = parsePostInput(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const { product, tokenHash } = context
  if (!await visitorAllowed(c, product.id, tokenHash!, 'post', ...VISITOR_LIMITS.post)) return tooMany(c)
  const source = body?.source === 'widget' ? 'widget' : 'portal'
  const post = await database(c.env).feedbackCreatePost(product.id, { kind: 'visitor', tokenHash: tokenHash!, source }, parsed.input)
  return 'error' in post ? postFailed(c, post.error) : c.json(post, 201)
}
