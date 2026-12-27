import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseBulk } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseBulk(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const updated = await database(c.env).eventBulkDates(id, input.ids, input.change, { actor: c.get('user').username, origin: new URL(c.req.url).origin })
  if (typeof updated === 'string') return c.json({ error: updated }, 409)
  return updated === null ? eventMissing(c) : c.json({ updated })
}
