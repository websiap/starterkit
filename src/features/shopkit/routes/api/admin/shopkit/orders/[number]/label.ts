import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Sets the order's status in one label set: `{ statusId }`. Answers the order's labels. */
export const POST: Handler<Env> = async (c) => {
  const body = (await jsonInput(c) ?? {}) as { statusId?: unknown }
  if (typeof body.statusId !== 'number' || !Number.isInteger(body.statusId) || body.statusId < 1) return invalidRequest(c)
  const labels = await database(c.env).shopkitSetOrderLabel(c.get('user').id, c.req.param('number') ?? '', body.statusId)
  return labels ? c.json(labels) : notFound(c, 'Order atau status label')
}
