import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTicket } from '@/features/event/contract'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseTicket(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const ticket = await database(c.env).eventSaveTicket(id, input)
  if (typeof ticket === 'string') return bad(c, ticket)
  return ticket ? c.json(ticket, 201) : eventMissing(c)
}
