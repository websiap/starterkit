import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's kuota bersama, with what each uses on the next date. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const groups = await database(c.env).eventCapacityGroups(id)
  return groups ? c.json(groups) : eventMissing(c)
}
