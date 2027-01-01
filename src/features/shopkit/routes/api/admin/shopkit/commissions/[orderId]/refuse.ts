import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Permanently refuses a waiting/pending commission (`affiliate.manage`). */
export const POST: Handler<Env> = async (c) => {
  const orderId = Number(c.req.param('orderId'))
  if (!Number.isInteger(orderId) || orderId < 1) return invalidRequest(c)
  const body = await jsonInput(c)
  if (!body || typeof body !== 'object') return invalidRequest(c)
  const result = await database(c.env).shopkitRefuseCommission(orderId, c.get('user').id, (body as Record<string, unknown>).reason)
  if ('ok' in result) return c.json(result)
  if ('errors' in result) return c.json(result, 422)
  return c.json({ error: result.error }, result.status)
}
