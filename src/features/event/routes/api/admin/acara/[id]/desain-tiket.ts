import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTicketDesign } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** The look of the event's tickets: accent, logo shown or not, date, and note. The logo has its own route. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseTicketDesign(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  return await database(c.env).eventSaveTicketDesign(id, input) ? c.json({ saved: true }) : eventMissing(c)
}
