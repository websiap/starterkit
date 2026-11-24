import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond } from '@/features/silsilah/http'

/** Cancels a link at once (admin). */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id ? respond(c, await database(c.env).silsilahShareRevoke(actorOf(c), id)) : invalidId(c)
}
