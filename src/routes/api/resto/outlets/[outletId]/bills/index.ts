import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoBills(c.get('user').id, p.outletId)) : badId(c)
}

/** A retry with the same operation key returns the same bill with 200 instead of 201. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoCreateBill(c.get('user').id, p.outletId, input)
  return reply(c, result, 'replayed' in result ? 200 : 201)
}
