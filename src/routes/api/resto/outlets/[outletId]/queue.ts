import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseId } from '@/features/resto/contract'
import { badId, ids, reply } from '@/features/resto/http'

/** Kitchen queue; `?stationId=` narrows it to one station. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const raw = c.req.query('stationId')
  const stationId = raw === undefined ? null : parseId(raw)
  if (raw !== undefined && stationId === null) return badId(c)
  return reply(c, await database(c.env).restoKitchenQueue(c.get('user').id, p.outletId, stationId))
}
