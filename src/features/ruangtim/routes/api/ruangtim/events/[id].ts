import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { eventChange, occurrenceParam } from '../../../../contract-schedule'
import { answer, idParam, invalid, userIdOf } from '../../../../http'

const missing = { error: 'Jadwal tidak ditemukan.' }

/** The event, at the occurrence `?at=<start>` (default: the next one). */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  return answer(c, await database(c.env).ruangtimEvent(userIdOf(c), id, occurrenceParam(c.req.query('at'))))
}

/** Any of the create fields, `archived`, or `cancel: { at, cancelled }` for one occurrence. */
export const PATCH: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json(missing, 404)
  const body = await jsonInput(c)
  if (!body) return invalid(c)
  const change = eventChange(body)
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimChangeEvent(userIdOf(c), id, change))
}
