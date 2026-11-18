import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** Transfer orders waiting for the organizer to check the money. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return c.json(await database(c.env).eventPendingTransfers(id))
}
