import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { rangeOf } from '../../../../../contract-schedule'
import { answer, idParam, userIdOf } from '../../../../../http'

/** The room's event occurrences in `?from=&to=` (ms); `?archived=1` lists the archived events instead. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  if (c.req.query('archived') === '1') return answer(c, await database(c.env).ruangtimArchivedEvents(userIdOf(c), id))
  const range = rangeOf(c.req.query('from'), c.req.query('to'))
  if ('error' in range) return answer(c, range)
  return answer(c, await database(c.env).ruangtimEvents(userIdOf(c), id, range.from, range.to))
}
