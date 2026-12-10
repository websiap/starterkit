import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** `?status=open|closed&difference=1&userId=&from=&to=`: shifts of the outlet (a cashier sees only their own). */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoShifts(c.get('user').id, p.outletId, { ...c.req.query() })) : badId(c)
}

/** Body `{ key, openingFloat }`: opens the caller's shift. A retry with the same key returns the same shift with 200 instead of 201. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoOpenShift(c.get('user').id, p.outletId, input)
  return reply(c, result, 'replayed' in result ? 200 : 201)
}
