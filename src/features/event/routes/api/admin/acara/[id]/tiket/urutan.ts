import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseOrder } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** `{ ids }`: the tickets of one category in their new order. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const ids = parseOrder(await jsonInput(c))
  if (!ids) return bad(c, 'Urutan tidak valid.')
  return await database(c.env).eventSortTickets(id, ids) ? c.json({ sorted: true }) : bad(c, 'Urutan tidak valid.')
}
