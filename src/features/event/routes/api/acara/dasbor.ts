import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isDashboardPeriod } from '@/features/event/contract'
import { database } from '@/server/db'

/** The organizer dashboard: KPIs for `periode` (default 30 hari) against the period before, chart, next dates, latest orders. */
export const GET: Handler<Env> = async (c) => {
  const period = c.req.query('periode')
  return c.json(await database(c.env).eventOrganizerDashboard(isDashboardPeriod(period) ? period : '30-hari'))
}
