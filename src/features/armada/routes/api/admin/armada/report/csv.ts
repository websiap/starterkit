import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isFailure } from '@/features/armada/contract'
import { usageCsv } from '@/features/armada/csv'
import { respond } from '@/features/armada/http'
import { database } from '@/server/db'

/** The bookings behind a month's report, as a file. */
export const GET: Handler<Env> = async (c) => {
  const month = c.req.query('month') ?? ''
  const result = await database(c.env).armadaUsage(c.get('user').id, month)
  if (isFailure(result)) return respond(c, result)
  // Only a real month reaches this line, so it is safe in the header.
  return c.body(usageCsv(result.lines, result.zone), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="armada-${month}.csv"` })
}
