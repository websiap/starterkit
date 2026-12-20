import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf } from '@/features/sites/http'
import { parseReportInput, REPORT_MESSAGES } from '@/features/reports/contract'

/** Every report, newest first, with its link's secret (admins only; others get an empty list). */
export const GET: Handler<Env> = async c => c.json(await database(c.env).reportsList(actorOf(c)))

/** Buat laporan: `{ client, month: 'YYYY-MM', time_zone, note }`. The numbers are worked out now and never change. */
export const POST: Handler<Env> = async c => {
  const input = parseReportInput(await jsonInput(c))
  if (!input) return c.json({ error: REPORT_MESSAGES.badReport }, 400)
  const report = await database(c.env).reportsCreate(actorOf(c), input)
  if (!report) return c.json({ error: REPORT_MESSAGES.notFound }, 404)
  return 'error' in report ? c.json(report, 400) : c.json(report, 201)
}
