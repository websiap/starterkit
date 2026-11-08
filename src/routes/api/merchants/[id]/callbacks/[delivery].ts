import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { merchantMissing, merchantParam } from '@/features/merchants/http'
import { database } from '@/server/db'

/** POST: queues a delivery that gave up for one more send now. */
export const POST: Handler<Env> = async (c) => {
  const id = merchantParam(c)
  const delivery = c.req.param('delivery') ?? ''
  if (!id) return merchantMissing(c)
  return await database(c.env).retryCallback(c.get('user').id, id, delivery)
    ? c.json({ queued: true })
    : c.json({ error: 'Pengiriman tidak ditemukan atau masih dalam antrean.' }, 404)
}
