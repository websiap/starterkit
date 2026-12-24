import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ key, kind: 'IN' | 'OUT', amount, reason }`: cash into or out of the owner's open shift. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'shiftId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoShiftCash(c.get('user').id, p.outletId, p.shiftId, input), 201) : c.json({ error: 'Input tidak valid.' }, 400)
}
