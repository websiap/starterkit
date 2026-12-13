import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { invalidRequest, mailDeliverSoon } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Pembayaran Online, for whoever holds the invoice link (`secret` in the body).
export const access = 'public'

/** `{ secret }` answers Duitku's payment page (`url`); `{ secret, check: true }` asks Duitku whether it was paid (`settled`). */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { secret?: unknown; check?: unknown } | null
  if (typeof body?.secret !== 'string') return invalidRequest(c)
  const db = database(c.env), number = c.req.param('number') ?? ''
  if (body.check === true) {
    const result = await db.shopkitCheckOnline(number, body.secret, clientKey(c))
    if ('error' in result) return c.json({ error: result.error }, result.status)
    if (result.settled) mailDeliverSoon(c)
    return c.json(result)
  }
  const result = await db.shopkitStartOnline(number, body.secret, clientKey(c), new URL(c.req.url).origin)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
