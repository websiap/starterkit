import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ counted, note }`: a supervisor or company admin closes someone's shift; the note is the reason. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'shiftId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoCloseShift(c.get('user').id, p.outletId, p.shiftId, input, true)) : c.json({ error: 'Input tidak valid.' }, 400)
}
