import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCommentBody } from '@/features/feedback/contract'
import { bad, idParam, invalidId, positiveId, postFailed, staffActor } from '@/features/feedback/http'

/** `{ productId, body }`: a staff member edits their own comment. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseCommentBody(body)
  if ('error' in parsed) return bad(c, parsed.error)
  const result = await database(c.env).feedbackUpdateComment(productId, staffActor(c), id, parsed.body)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}

/** `?productId=`: staff delete any comment (one with replies stays as "Komentar dihapus"). */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackDeleteComment(productId, staffActor(c), id)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
