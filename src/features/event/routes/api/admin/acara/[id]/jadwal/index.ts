import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDateInput } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Adds one date to a recurring event. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseDateInput(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const date = await database(c.env).eventAddDate(id, input)
  if (typeof date === 'string') return c.json({ error: date }, 409)
  return date ? c.json(date, 201) : eventMissing(c)
}
