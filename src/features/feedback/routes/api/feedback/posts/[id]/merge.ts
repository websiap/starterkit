import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad, idParam, invalidId, positiveId, postFailed } from '@/features/feedback/http'

/** `{ productId, targetId }`: folds this post into the target (or the target's root). Answers the root. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  const targetId = positiveId(body?.targetId)
  if (productId === null || targetId === null) return bad(c, 'Pilih masukan tujuannya.')
  const post = await database(c.env).feedbackMergePost(productId, id, targetId)
  return 'error' in post ? postFailed(c, post.error) : c.json(post)
}

/** `?productId=`: takes the post out of its root again. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const post = await database(c.env).feedbackUnmergePost(productId, id)
  return 'error' in post ? postFailed(c, post.error) : c.json(post)
}
