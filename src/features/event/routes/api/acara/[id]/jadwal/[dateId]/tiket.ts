import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { dateMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's tickets with their settings on this date. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const dateId = idParam(c, 'dateId')
  if (id === null || dateId === null) return invalidId(c)
  const rows = await database(c.env).eventDateTickets(id, dateId)
  return rows ? c.json(rows) : dateMissing(c)
}
