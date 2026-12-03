import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseStaffPostPatch } from '@/features/feedback/contract'
import { bad, idParam, invalid, invalidId, positiveId, postFailed } from '@/features/feedback/http'

/** `?productId=`: one post with every comment, internal notes included. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const post = await database(c.env).feedbackPost(productId, { id }, { kind: 'staff' })
  return post ? c.json(post) : postFailed(c, 'missing')
}

/** `{ productId, status?, boardId?, pinned?, title?, body? }`. The slug stays when the title changes. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseStaffPostPatch(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const post = await database(c.env).feedbackStaffUpdatePost(productId, id, parsed.patch)
  return 'error' in post ? postFailed(c, post.error) : c.json(post)
}

/** `?productId=`: deletes the post, its votes and comments. Posts merged into it come back on their own. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackStaffDeletePost(productId, id)
  return 'error' in result ? postFailed(c, result.error) : c.json(result)
}
