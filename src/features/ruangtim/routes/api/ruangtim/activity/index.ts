import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseActivityQuery } from '../../../../contract-activity'
import { answer, userIdOf } from '../../../../http'

/** The Aktivitas feed (leaders): `?from=&to=` (days), `feature=`, `room=`, `person=`, `before=` (next page). */
export const GET: Handler<Env> = async c => {
  const query = parseActivityQuery(name => c.req.query(name))
  if ('error' in query) return answer(c, query)
  return answer(c, await database(c.env).ruangtimActivity(userIdOf(c), query))
}
