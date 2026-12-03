import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseChangelog } from '@/features/feedback/contract'
import { bad, helpFailed, idParam, invalid, invalidId, positiveId } from '@/features/feedback/http'

/** `?productId=`: one entry with its linked posts. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const entry = await database(c.env).feedbackChangelogEntry(productId, { id }, 'staff')
  return entry ? c.json(entry) : helpFailed(c, 'missing')
}

/** `{ productId, version, title, body, postIds }`. Anyone on the team saves a draft; a published entry only Pengelola. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseChangelog(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const entry = await database(c.env).feedbackUpdateChangelog(productId, id, parsed.input, c.get('user').role === 'admin')
  return 'error' in entry ? helpFailed(c, entry.error) : c.json(entry)
}

/** `?productId=`: deletes a draft (a published entry only Pengelola). Linked posts stay. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackDeleteChangelog(productId, id, c.get('user').role === 'admin')
  return 'error' in result ? helpFailed(c, result.error) : c.json(result)
}
