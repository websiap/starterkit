import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDateInput } from '@/features/event/contract'
import { bad, dateMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const dateId = idParam(c, 'dateId')
  if (id === null || dateId === null) return invalidId(c)
  const input = parseDateInput(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const date = await database(c.env).eventUpdateDate(id, dateId, input, { actor: c.get('user').username, origin: new URL(c.req.url).origin })
  if (typeof date === 'string') return c.json({ error: date }, 409)
  return date ? c.json(date) : dateMissing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const dateId = idParam(c, 'dateId')
  if (id === null || dateId === null) return invalidId(c)
  const result = await database(c.env).eventDeleteDate(id, dateId)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ deleted: true }) : dateMissing(c)
}
