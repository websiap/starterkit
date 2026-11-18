import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseRefund } from '@/features/event/contract'
import { bad, idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Catat refund: records money returned outside the app (`{ amount }`). */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const amount = parseRefund(await jsonInput(c))
  if (typeof amount === 'string') return bad(c, amount)
  const result = await database(c.env).eventRecordRefund(id, orderId, c.get('user').username, amount)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : staffOrderMissing(c)
}
