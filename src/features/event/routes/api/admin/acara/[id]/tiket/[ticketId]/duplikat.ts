import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  const ticketId = idParam(c, 'ticketId')
  if (id === null || ticketId === null) return invalidId(c)
  const copy = await database(c.env).eventDuplicateTicket(id, ticketId)
  return copy ? c.json(copy, 201) : c.json({ error: 'Tiket tidak ditemukan.' }, 404)
}
