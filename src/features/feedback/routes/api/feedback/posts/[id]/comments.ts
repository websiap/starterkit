import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCommentInput } from '@/features/feedback/contract'
import { bad, idParam, invalid, invalidId, positiveId, postFailed, staffActor } from '@/features/feedback/http'

/** `{ productId, body, parentId?, internal? }`: a team comment ("Tim") or an internal note. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseCommentInput(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const comment = await database(c.env).feedbackAddComment(productId, staffActor(c), id, parsed.input)
  return 'error' in comment ? postFailed(c, comment.error) : c.json(comment, 201)
}
