import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { attendeeMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** One attendee for the attendee sheet. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const attendeeId = idParam(c, 'attendeeId')
  if (id === null || attendeeId === null) return invalidId(c)
  const attendee = await database(c.env).eventAttendee(id, attendeeId)
  return attendee ? c.json(attendee) : attendeeMissing(c)
}
