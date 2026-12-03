import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseCollection } from '@/features/feedback/contract'
import { bad, helpFailed, invalid, positiveId, productMissing } from '@/features/feedback/http'

/** `{ productId, name, description, isPublic }`: a new collection at the end of the product's list. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseCollection(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const collection = await database(c.env).feedbackCreateCollection(productId, parsed.input)
  return collection ? c.json(collection, 201) : productMissing(c)
}

/** `{ productId, ids }`: the product's collections in their new order (every collection exactly once). */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  const ids = Array.isArray(body?.ids) ? body.ids.map(positiveId) : null
  if (productId === null || !ids || ids.includes(null)) return bad(c, 'Permintaan tidak valid.')
  const result = await database(c.env).feedbackOrderCollections(productId, ids as number[])
  return 'error' in result ? helpFailed(c, result.error) : c.json(result)
}
