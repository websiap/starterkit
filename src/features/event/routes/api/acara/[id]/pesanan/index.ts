import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's orders: search, filters (status, refund, source, tiket, tanggal), sort, and pages. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const page = await database(c.env).eventOrders(id, new URL(c.req.url).search)
  return page ? c.json(page) : eventMissing(c)
}
