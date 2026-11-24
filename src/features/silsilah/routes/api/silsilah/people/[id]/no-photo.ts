import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond } from '@/features/silsilah/http'

/** Removes the profile photo. The object is deleted only when no other person uses it. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const result = await database(c.env).silsilahSetPhoto(actorOf(c), id, null)
  if (!('error' in result) && result.orphanKey) await c.env.PHOTOS.delete(result.orphanKey)
  return respond(c, result)
}
