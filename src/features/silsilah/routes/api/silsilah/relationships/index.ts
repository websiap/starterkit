import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** `{ personId, relativeId, role, marriageDate?, divorceDate? }`: the relative is the `role` of the person. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data hubungan tidak valid.' }, 400)
  return respond(c, await database(c.env).silsilahCreateRelationship(actorOf(c), input), 201)
}
