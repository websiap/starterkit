import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** `{ keepId, removeId, keepVersion, removeVersion }`: merges the second person into the first (editors). */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data penggabungan tidak valid.' }, 400)
  const result = await database(c.env).silsilahMerge(actorOf(c), input)
  if (!('error' in result) && result.orphanKey) await c.env.PHOTOS.delete(result.orphanKey)
  return respond(c, 'error' in result ? result : { ...result, orphanKey: undefined })
}
