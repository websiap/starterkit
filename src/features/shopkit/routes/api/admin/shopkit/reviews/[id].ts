import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { idParam, invalidRequest, notFound } from '@/features/shopkit/http'
import { parseReviewAction } from '@/features/shopkit/review'
import { database } from '@/server/db'

/** Hide with a reason, show again, or reply. Staff never write a review or change its stars or text. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c), parsed = parseReviewAction(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = id === null ? null : await database(c.env).shopkitReviewAction(c.get('user').id, id, parsed.value)
  return result ? c.json(result) : notFound(c, 'Ulasan')
}
