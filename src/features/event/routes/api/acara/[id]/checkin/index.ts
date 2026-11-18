import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's check-in lists with their progress. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const lists = await database(c.env).eventCheckinLists(id)
  return lists ? c.json(lists) : eventMissing(c)
}
