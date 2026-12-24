import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond } from '@/features/silsilah/http'

/** Removes the profile photo. It can be taken back from the history. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  return respond(c, await database(c.env).silsilahSetPhoto(actorOf(c), id, null))
}
