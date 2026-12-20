import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { REPORT_TOKEN } from '@/features/reports/contract'
import { ReportView } from '@/features/reports/public/ReportView'

/**
 * A client report by its secret link, without a session. An unknown, revoked, or expired link is the 404 page (TC-34).
 * Not cached, not indexed, and the link is not sent on as a referrer when a link in the report is opened.
 */
export const GET: Handler<Env> = async c => {
  const token = c.req.param('token') ?? ''
  const report = REPORT_TOKEN.test(token) ? await database(c.env).reportsPublic(token) : null
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  c.header('Referrer-Policy', 'no-referrer')
  if (!report) return c.notFound()
  return c.render(<ReportView report={report} />)
}
