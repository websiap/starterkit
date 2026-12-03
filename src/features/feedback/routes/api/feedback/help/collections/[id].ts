import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCollection } from '@/features/feedback/contract'
import { bad, helpFailed, idParam, invalid, invalidId, positiveId } from '@/features/feedback/http'

/** `{ productId, name, description, isPublic }`. The slug stays, so portal links keep working. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseCollection(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const collection = await database(c.env).feedbackUpdateCollection(productId, id, parsed.input)
  return collection ? c.json(collection) : helpFailed(c, 'collection')
}

/** `?productId=`. A collection that still has articles is refused (409). */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackDeleteCollection(productId, id)
  return 'error' in result ? helpFailed(c, result.error === 'missing' ? 'collection' : result.error) : c.json(result)
}
