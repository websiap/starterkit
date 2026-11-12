import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ from, to, reason? }`: moves one line along the SPEC's state table. `from` is the state the screen showed. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'itemId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoItemStatus(c.get('user').id, p.outletId, p.itemId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
