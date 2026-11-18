import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinDenied, checkinWho } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** Cari (`?q=`): attendees by name, email, WhatsApp, ticket code, or order code. */
export const GET: Handler<Env> = async (c) => {
  const who = await checkinWho(c)
  if (!who) return checkinDenied(c)
  const result = await database(c.env).eventCheckinSearch(checkinCode(c), who, c.req.query('q') ?? '')
  return result ? c.json(result) : checkinDenied(c)
}
