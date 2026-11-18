import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDateTickets } from '@/features/event/contract'
import { bad, dateMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** `{ settings }`: which tickets this date shows, and its own prices and quantities. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const dateId = idParam(c, 'dateId')
  if (id === null || dateId === null) return invalidId(c)
  const settings = parseDateTickets(await jsonInput(c))
  if (typeof settings === 'string') return bad(c, settings)
  const rows = await database(c.env).eventSaveDateTickets(id, dateId, settings)
  if (typeof rows === 'string') return c.json({ error: rows }, 409)
  return rows ? c.json(rows) : dateMissing(c)
}
