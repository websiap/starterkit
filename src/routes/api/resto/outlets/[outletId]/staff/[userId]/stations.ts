import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ stationIds }`: the complete set of stations this kitchen staff member works at. */
export const PUT: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'userId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoSetStations(c.get('user').id, p.outletId, p.userId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
