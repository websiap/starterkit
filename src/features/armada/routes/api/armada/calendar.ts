import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** `?from=2027-03-01&to=2027-03-31`, both days included, and `&car=3` for one car. */
export const GET: Handler<Env> = async (c) => {
  const car = c.req.query('car')
  return respond(c, await database(c.env).armadaCalendar(c.get('user').id, { from: c.req.query('from') ?? '', to: c.req.query('to') ?? '', car: car ? Number(car) || 0 : null }))
}
