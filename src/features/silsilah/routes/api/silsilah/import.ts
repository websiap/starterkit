import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/**
 * A chunk of an import (admin): `{ importId, mode, people?, relationships?, last?, confirmTitle? }`. Photos are not part
 * of it: the page uploads them one by one after the last chunk.
 */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data impor tidak valid.' }, 400)
  return respond(c, await database(c.env).silsilahImport(actorOf(c), input))
}
