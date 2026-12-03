import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parsePostInput, parsePostQuery } from '@/features/feedback/contract'
import { bad, invalid, positiveId, postFailed, productMissing, staffActor } from '@/features/feedback/http'

/** `?productId&board&status&sort&q&cursor`: root posts of one product, private boards included. */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  if (productId === null) return productMissing(c)
  const query = parsePostQuery(c.req.query())
  if ('error' in query) return bad(c, query.error)
  const page = await database(c.env).feedbackPosts(productId, query, { kind: 'staff' })
  return page ? c.json(page) : productMissing(c)
}

/** `{ productId, boardId, title, body }`: a post by the team (source `staff`, no vote). */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parsePostInput(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const post = await database(c.env).feedbackCreatePost(productId, staffActor(c), parsed.input)
  return 'error' in post ? postFailed(c, post.error) : c.json(post, 201)
}
