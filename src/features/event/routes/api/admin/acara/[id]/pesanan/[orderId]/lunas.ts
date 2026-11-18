import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The organizer received a transfer: the order completes. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const result = await database(c.env).eventMarkPaid(id, orderId, c.get('user').username)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : c.json({ error: 'Pesanan tidak ditemukan.' }, 404)
}
