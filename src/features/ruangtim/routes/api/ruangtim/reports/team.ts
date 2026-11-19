import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseReportQuery } from '../../../../contract-reports'
import { answer, userIdOf } from '../../../../http'

/** One row per person I may see a report of (leaders): `?from=`, `to=`, `room=`. */
export const GET: Handler<Env> = async c => {
  const query = parseReportQuery(name => c.req.query(name))
  if ('error' in query) return answer(c, query)
  return answer(c, await database(c.env).ruangtimTeamReport(userIdOf(c), query))
}
