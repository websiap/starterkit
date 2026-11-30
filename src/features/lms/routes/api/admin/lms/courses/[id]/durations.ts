import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseDurations } from '@/features/lms/contract'
import { MESSAGES, body, idParam, invalidId, missing } from '@/features/lms/http'
import { database } from '@/server/db'

/** `{ durations: [{ id, seconds }, ...] }`: sets many lesson durations at once (the bulk YouTube fetch); answers the curriculum. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const durations = parseDurations(await body(c))
  if (!durations) return c.json({ error: MESSAGES.durations }, 400)
  const curriculum = await database(c.env).lmsSetDurations(id, durations)
  return curriculum ? c.json(curriculum) : missing(c, 'Kursus')
}
