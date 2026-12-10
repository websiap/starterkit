import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ key, serviceType, tableId?, customerName?, item }`: the first tap of a new order creates the bill with its first line. A retry with the same key answers 200 with the same bill. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoStartOrder(c.get('user').id, p.outletId, input)
  return reply(c, result, 'replayed' in result ? 200 : 201)
}
