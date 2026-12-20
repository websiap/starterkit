import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { REPORT_MESSAGES } from '@/features/reports/contract'

export const GET: Handler<Env> = async c => {
  const id = routeId(c)
  const report = id === null ? null : await database(c.env).reportsGet(actorOf(c), id)
  return report ? c.json(report) : c.json({ error: REPORT_MESSAGES.notFound }, 404)
}

/** Hapus laporan: its link stops working with it. */
export const DELETE: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).reportsDelete(actorOf(c), id)
  return result ? c.json(result) : c.json({ error: REPORT_MESSAGES.notFound }, 404)
}
