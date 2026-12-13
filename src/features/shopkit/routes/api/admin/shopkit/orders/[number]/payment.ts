import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon, notFound, staffNotify } from '@/features/shopkit/http'
import { parsePaymentAction } from '@/features/shopkit/order'
import { paymentPermission } from '@/features/shopkit/permissions'
import { refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Payment actions on an order: `{ action, ... }` (order.ts `PaymentAction`). */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const parsed = parsePaymentAction(body)
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const refused = await refuse(c, paymentPermission(parsed.value.action))
  if (refused) return refused
  const result = await database(c.env).shopkitOrderPaymentAction(c.get('user').id, c.req.param('number') ?? '', parsed.value, staffNotify(c, body))
  if (!result) return notFound(c, 'Pesanan')
  if ('ok' in result) mailDeliverSoon(c)
  return 'ok' in result ? c.json(result) : 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
