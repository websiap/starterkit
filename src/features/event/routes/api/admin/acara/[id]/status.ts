import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const status = (await jsonInput(c))?.status
  if (status !== 'draft' && status !== 'live' && status !== 'archived') return bad(c, 'Status tidak valid.')
  const event = await database(c.env).eventSetStatus(id, status)
  return event ? c.json(event) : eventMissing(c)
}
