import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseChangelog } from '@/features/feedback/contract'
import { bad, helpFailed, invalid, positiveId, productMissing } from '@/features/feedback/http'

/** `?productId=`: every entry of the product, drafts first, with their linked posts. */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  const entries = productId === null ? null : await database(c.env).feedbackChangelog(productId, 'staff')
  return entries ? c.json(entries) : productMissing(c)
}

/** `{ productId, version, title, body, postIds }`: a new draft. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseChangelog(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const entry = await database(c.env).feedbackCreateChangelog(productId, c.get('user').id, parsed.input)
  return 'error' in entry ? helpFailed(c, entry.error) : c.json(entry, 201)
}
