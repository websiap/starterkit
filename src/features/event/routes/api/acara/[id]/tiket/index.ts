import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const categories = await database(c.env).eventTickets(id)
  return categories ? c.json(categories) : eventMissing(c)
}
