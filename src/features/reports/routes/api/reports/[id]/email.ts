import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { REPORT_MESSAGES } from '@/features/reports/contract'

/** Kirim email: the link to the client's email, through the outbox, delivered after the answer. */
export const POST: Handler<Env> = async c => {
  const id = routeId(c)
  const db = database(c.env)
  const report = id === null ? null : await db.reportsEmail(actorOf(c), id, new URL(c.req.url).origin)
  if (!report) return c.json({ error: REPORT_MESSAGES.notFound }, 404)
  if ('error' in report) return c.json(report, 400)
  c.executionCtx.waitUntil(db.mailDeliver())
  return c.json(report)
}
