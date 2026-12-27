import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseEventPatch } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { removeUnused } from '@/features/event/media'

export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const patch = parseEventPatch(await jsonInput(c))
  if (typeof patch === 'string') return bad(c, patch)
  const result = await database(c.env).eventUpdate(id, patch, { actor: c.get('user').username, origin: new URL(c.req.url).origin })
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json(result) : eventMissing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const media = await database(c.env).eventMedia(id)
  const result = await database(c.env).eventDelete(id)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  if (result) await removeUnused(c, media)
  return result ? c.json({ deleted: true }) : eventMissing(c)
}
