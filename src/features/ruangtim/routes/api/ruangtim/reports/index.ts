import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId } from '../../../../contract'
import { parseReportQuery } from '../../../../contract-reports'
import { answer, userIdOf } from '../../../../http'

/** One person's Laporan Kinerja: `?person=` (default me), `from=`, `to=` (days), `room=`, `chart=day|week`. */
export const GET: Handler<Env> = async c => {
  const query = parseReportQuery(name => c.req.query(name))
  if ('error' in query) return answer(c, query)
  const person = c.req.query('person')
  const targetId = person ? positiveId(person) : null
  if (person && !targetId) return c.json({ error: 'Orang tidak valid.' }, 400)
  return answer(c, await database(c.env).ruangtimPersonReport(userIdOf(c), targetId, query))
}
