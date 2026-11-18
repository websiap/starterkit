import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { csvFile, eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The attendees the list shows (same filters), as CSV. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const csv = await database(c.env).eventAttendeesCsv(id, new URL(c.req.url).search)
  return csv === null ? eventMissing(c) : csvFile(csv, `peserta-${id}`)
}
