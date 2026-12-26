import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

// Public: counts the order as a purchase for the tracking tags, for whoever holds the invoice link (`secret` in the body).
export const access = 'public'

/** `purchase` only the first time an order counts; null when it does not (yet), or was counted before, in any browser. */
export const POST: Handler<Env> = async (c) => {
  const { secret } = (await jsonInput(c) ?? {}) as { secret?: unknown }
  const result = await database(c.env).shopkitCountPurchase(c.req.param('number') ?? '', typeof secret === 'string' ? secret : '')
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
