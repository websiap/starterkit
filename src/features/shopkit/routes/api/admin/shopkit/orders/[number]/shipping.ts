import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, notFound } from '@/features/shopkit/http'
import { parseShippingAction } from '@/features/shopkit/order'
import { database } from '@/server/db'

/** Shipping actions on an order: `{ action, ... }` (order.ts `ShippingAction`). */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseShippingAction(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitOrderShippingAction(c.get('user').id, c.req.param('number') ?? '', parsed.value)
  if (!result) return notFound(c, 'Pesanan')
  return 'ok' in result ? c.json(result) : 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
