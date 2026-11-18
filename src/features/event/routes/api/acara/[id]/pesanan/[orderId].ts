import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { database } from '@/server/db'

/** One order for the order sheet: items, attendees, payments, and timeline. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const order = await database(c.env).eventOrder(id, orderId)
  return order ? c.json(order) : staffOrderMissing(c)
}
