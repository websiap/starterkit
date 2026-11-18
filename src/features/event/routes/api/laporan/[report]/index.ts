import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { ORGANIZER_REPORTS, parseReportRange, type OrganizerReportId } from '@/features/event/contract'
import { bad } from '@/features/event/http'
import { database } from '@/server/db'

/** A report across events (pendapatan, acara, checkin) for `dari`..`sampai` (local days, each optional). */
export const GET: Handler<Env> = async (c) => {
  const report = c.req.param('report') ?? ''
  if (!Object.hasOwn(ORGANIZER_REPORTS, report)) return c.json({ error: 'Laporan tidak ditemukan.' }, 404)
  const range = parseReportRange(new URL(c.req.url).searchParams)
  if (typeof range === 'string') return bad(c, range)
  return c.json(await database(c.env).eventOrganizerReport(report as OrganizerReportId, range))
}
