import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { orderKey, orderMissing } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** The buyer leaves checkout: the reserved tickets go back. */
export const POST: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  const result = await database(c.env).eventCancelReserved(code, token)
  if (result === null) return orderMissing(c)
  return result ? c.json({ cancelled: true }) : c.json({ error: 'Pesanan ini sudah tidak bisa dibatalkan di sini.' }, 409)
}
