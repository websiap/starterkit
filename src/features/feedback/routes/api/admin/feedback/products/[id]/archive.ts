import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad, idParam, invalidId, productMissing } from '@/features/feedback/http'

/** `{ archived }`: archive (portal and widget answer 404, data stays) or restore. Products are never deleted. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const archived = (await jsonInput(c))?.archived
  if (typeof archived !== 'boolean') return bad(c, 'Permintaan tidak valid.')
  const product = await database(c.env).feedbackSetArchived(id, archived)
  return product ? c.json(product) : productMissing(c)
}
