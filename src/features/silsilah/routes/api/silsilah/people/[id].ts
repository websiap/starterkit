import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond, versionMissing, versionQuery } from '@/features/silsilah/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  return id ? respond(c, await database(c.env).silsilahPerson(actorOf(c), id)) : invalidId(c)
}

/** `{ version, ...fields }`: only the fields sent change. */
export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data orang tidak valid.' }, 400)
  const { version, ...fields } = input
  if (typeof version !== 'number') return versionMissing(c)
  return respond(c, await database(c.env).silsilahUpdatePerson(actorOf(c), id, version, fields))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const version = versionQuery(c)
  if (version === null) return versionMissing(c)
  return respond(c, await database(c.env).silsilahDeletePerson(actorOf(c), id, version))
}
