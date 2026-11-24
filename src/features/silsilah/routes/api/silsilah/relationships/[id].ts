import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { actorOf, idParam, invalidId, respond, versionMissing, versionQuery } from '@/features/silsilah/http'

/** `{ version, subtype?, marriageDate?, divorceDate? }` */
export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Data hubungan tidak valid.' }, 400)
  const { version, ...change } = input
  if (typeof version !== 'number') return versionMissing(c)
  return respond(c, await database(c.env).silsilahUpdateRelationship(actorOf(c), id, version, change))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (!id) return invalidId(c)
  const version = versionQuery(c)
  if (version === null) return versionMissing(c)
  return respond(c, await database(c.env).silsilahDeleteRelationship(actorOf(c), id, version))
}
