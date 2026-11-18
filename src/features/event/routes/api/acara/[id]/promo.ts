import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's promo codes with their uses. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const codes = await database(c.env).eventPromoCodes(id)
  return codes ? c.json(codes) : eventMissing(c)
}
