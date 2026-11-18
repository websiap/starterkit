import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { EVENT_REPORTS, parseReportRange, type EventReportId } from '@/features/event/contract'
import { bad, csvFile, eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The report as CSV (same period). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const report = c.req.param('report') ?? ''
  if (!Object.hasOwn(EVENT_REPORTS, report)) return c.json({ error: 'Laporan tidak ditemukan.' }, 404)
  const range = parseReportRange(new URL(c.req.url).searchParams)
  if (typeof range === 'string') return bad(c, range)
  const csv = await database(c.env).eventReportCsv(id, report as EventReportId, range)
  return csv === null ? eventMissing(c) : csvFile(csv, `laporan-${report}-${id}`)
}
