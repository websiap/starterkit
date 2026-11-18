import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinDenied, checkinWho } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** A WebSocket that says "changed" after each check-in on the list (`?s=` is a link session; staff use their cookie). */
export const GET: Handler<Env> = async (c) => {
  const who = await checkinWho(c)
  const db = database(c.env)
  if (!who || !await db.eventCheckinAllowed(checkinCode(c), who)) return checkinDenied(c)
  return db.fetch(c.req.raw)
}
