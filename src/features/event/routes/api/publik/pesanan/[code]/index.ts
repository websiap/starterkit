import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { orderKey, orderMissing } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** The order behind a buyer's link (`?t=` is its secret token). */
export const GET: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  c.header('Cache-Control', 'no-store')
  const order = await database(c.env).eventPublicOrder(code, token)
  return order ? c.json(order) : orderMissing(c)
}
