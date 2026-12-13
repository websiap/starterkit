import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { notifyBuyer } from '@/features/shopkit/notifications'
import { parseCheckout } from '@/features/shopkit/order'
import { database } from '@/server/db'

// Public: Buat Pesanan. The Durable Object re-checks everything in one write; a visitor may create a limited number
// of orders per 15 minutes.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const parsed = parseCheckout(await jsonInput(c))
  if (!parsed) return invalidRequest(c)
  if ('errors' in parsed) return c.json(parsed, 422)
  const result = await database(c.env).shopkitCreateOrder(parsed.value, clientKey(c), await customerHash(c), notifyBuyer(new URL(c.req.url).origin))
  if ('created' in result) { mailDeliverSoon(c); return c.json(result.created, 201) }
  if ('errors' in result) return c.json(result, 422)
  if ('conflict' in result) return c.json(result.conflict, 409)
  return c.json({ error: result.limited }, 429)
}
