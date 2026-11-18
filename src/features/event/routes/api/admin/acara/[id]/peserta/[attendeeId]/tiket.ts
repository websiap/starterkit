import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { attendeeMissing, bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Moves the attendee to another ticket type (`{ ticket_type_id, override }`). A full ticket answers 409 with `full: true`. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const attendeeId = idParam(c, 'attendeeId')
  if (id === null || attendeeId === null) return invalidId(c)
  const body = await jsonInput(c)
  if (!body || !Number.isSafeInteger(body.ticket_type_id)) return bad(c, 'Pilih tiket.')
  const result = await database(c.env).eventChangeAttendeeTicket(id, attendeeId, c.get('user').username, body.ticket_type_id as number, body.override === true)
  if (result === null) return attendeeMissing(c)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  if (typeof result === 'object') return c.json({ error: result.full, full: true }, 409)
  return c.json({ saved: true })
}
