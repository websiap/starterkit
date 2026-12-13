import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { mailDeliverSoon, notFound, staffNotify } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Kirim Ulang Produk Digital: emails a paid order's digital products to its buyer again. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const result = await database(c.env).shopkitResendDigital(c.req.param('number') ?? '', staffNotify(c, body), c.get('user').id)
  if (!result) return notFound(c, 'Pesanan')
  if ('ok' in result) mailDeliverSoon(c)
  return 'ok' in result ? c.json(result) : c.json({ error: result.error }, result.status)
}
