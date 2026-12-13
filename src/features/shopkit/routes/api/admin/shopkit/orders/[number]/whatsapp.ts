import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound, staffNotify } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** The Template WhatsApp filled for this order, for the WhatsApp dialog. */
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitOrderWhatsapp(c.req.param('number') ?? '', staffNotify(c, null))
  return result ? c.json(result) : notFound(c, 'Pesanan')
}
