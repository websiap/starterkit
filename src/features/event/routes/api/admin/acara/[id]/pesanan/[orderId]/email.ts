import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { database } from '@/server/db'

/** Kirim ulang email: the mail for the order's current status, to the buyer. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const result = await database(c.env).eventResendMail(id, orderId, c.get('user').username, new URL(c.req.url).origin)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : staffOrderMissing(c)
}
