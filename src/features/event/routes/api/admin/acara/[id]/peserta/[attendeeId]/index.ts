import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseContact, parseNotes } from '@/features/event/contract'
import { attendeeMissing, bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** The attendee's name, email, WhatsApp, and internal notes. */
export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  const attendeeId = idParam(c, 'attendeeId')
  if (id === null || attendeeId === null) return invalidId(c)
  const body = await jsonInput(c)
  const input = parseContact(body, 'peserta')
  if (typeof input === 'string') return bad(c, input)
  const notes = parseNotes(body)
  if (notes === null) return bad(c, 'Catatan maks. 2.000 karakter.')
  return await database(c.env).eventUpdateAttendee(id, attendeeId, c.get('user').username, { ...input, notes }) ? c.json({ saved: true }) : attendeeMissing(c)
}
