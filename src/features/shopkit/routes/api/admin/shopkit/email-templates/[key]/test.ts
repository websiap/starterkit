import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { mailDeliverSoon, staffNotify } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Kirim test email: `{ to }`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { to?: unknown } | null
  const result = await database(c.env).shopkitSendTestEmail(c.req.param('key') ?? '', body?.to, staffNotify(c, null))
  if ('ok' in result) { mailDeliverSoon(c); return c.json(result) }
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
