import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

const BATCH = 1000

/**
 * A chunk of an import (admin): `{ importId, mode, people?, relationships?, last?, confirmTitle? }`. Photos are not part
 * of it: the page uploads them one by one after the last chunk. Objects of photos that a replaced tree no longer uses
 * are deleted here, after the write.
 */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data impor tidak valid.' }, 400)
  const result = await database(c.env).silsilahImport(actorOf(c), input)
  const keys = 'orphanKeys' in result ? result.orphanKeys : []
  for (let from = 0; from < keys.length; from += BATCH) await c.env.PHOTOS.delete(keys.slice(from, from + BATCH))
  return respond(c, 'orphanKeys' in result ? { ...result, orphanKeys: undefined } : result)
}
