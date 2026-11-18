import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseAttendeeNames } from '@/features/event/contract'
import { bad, orderKey, orderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** The buyer renames attendees (`{ attendees: [{ code, name }] }`) until the date starts. */
export const PUT: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  const names = parseAttendeeNames(await jsonInput(c))
  if (typeof names === 'string') return bad(c, names)
  const result = await database(c.env).eventRenameAttendees(code, token, names)
  if (result === null) return orderMissing(c)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return c.json({ saved: true })
}
