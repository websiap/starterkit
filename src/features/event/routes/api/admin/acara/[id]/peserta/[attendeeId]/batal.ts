import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { attendeeMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** Cancels one attendee and releases its ticket; the order's amounts stay. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const attendeeId = idParam(c, 'attendeeId')
  if (id === null || attendeeId === null) return invalidId(c)
  const result = await database(c.env).eventCancelAttendee(id, attendeeId, c.get('user').username)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ cancelled: true }) : attendeeMissing(c)
}
