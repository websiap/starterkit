import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The moved and cancelled dates of the last 30 days whose buyers email could not all reach. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const changes = await database(c.env).eventDateChanges(id)
  return changes ? c.json(changes) : eventMissing(c)
}
