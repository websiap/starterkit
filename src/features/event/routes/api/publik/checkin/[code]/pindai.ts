import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinDenied, checkinWho } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** A scanned or typed ticket code (`{ code }`): checks the attendee in, or says why not. */
export const POST: Handler<Env> = async (c) => {
  const who = await checkinWho(c)
  if (!who) return checkinDenied(c)
  const body = await jsonInput(c)
  const ticket = typeof body?.code === 'string' ? body.code.slice(0, 300) : ''
  const result = await database(c.env).eventCheckinScan(checkinCode(c), who, ticket)
  return result ? c.json(result) : checkinDenied(c)
}
