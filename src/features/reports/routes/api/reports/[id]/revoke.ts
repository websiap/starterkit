import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { REPORT_MESSAGES } from '@/features/reports/contract'

/** Cabut link: the report's link answers 404 from now on. Final. */
export const POST: Handler<Env> = async c => {
  const id = routeId(c)
  const report = id === null ? null : await database(c.env).reportsRevoke(actorOf(c), id)
  return report ? c.json(report) : c.json({ error: REPORT_MESSAGES.notFound }, 404)
}
