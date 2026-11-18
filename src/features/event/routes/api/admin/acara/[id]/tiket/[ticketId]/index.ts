import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTicket } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = (c: Context<Env>) => c.json({ error: 'Tiket tidak ditemukan.' }, 404)

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const ticketId = idParam(c, 'ticketId')
  if (id === null || ticketId === null) return invalidId(c)
  const input = parseTicket(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const ticket = await database(c.env).eventSaveTicket(id, input, ticketId)
  if (typeof ticket === 'string') return bad(c, ticket)
  return ticket ? c.json(ticket) : missing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const ticketId = idParam(c, 'ticketId')
  if (id === null || ticketId === null) return invalidId(c)
  const result = await database(c.env).eventDeleteTicket(id, ticketId)
  if (typeof result === 'string') return c.json({ error: result }, 409)
  return result ? c.json({ deleted: true }) : missing(c)
}
