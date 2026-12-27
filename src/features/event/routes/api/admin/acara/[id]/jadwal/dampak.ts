import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { bad, eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** What moving or cancelling the dates `?ids=1,2` touches: orders, attendees, money, and what keeps its own time. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const ids = (c.req.query('ids') ?? '').split(',')
  if (ids.length > 500 || ids.some((value) => !/^[1-9]\d{0,14}$/.test(value))) return bad(c, 'Pilih tanggal yang akan diubah.')
  const impact = await database(c.env).eventDateImpact(id, ids.map(Number))
  return impact ? c.json(impact) : eventMissing(c)
}
