import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).silsilahListPeople(actorOf(c), new URL(c.req.url).search))

/** `{ ...person fields, relations?: [{ ofPersonId, role, marriageDate?, divorceDate? }] }`: the new person is the `role` of `ofPersonId`. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data orang tidak valid.' }, 400)
  const { relations, ...fields } = input
  if (relations !== undefined && !Array.isArray(relations)) return c.json({ error: 'Data hubungan tidak valid.' }, 400)
  return respond(c, await database(c.env).silsilahCreatePerson(actorOf(c), fields, relations), 201)
}
