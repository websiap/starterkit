import { database, input, reply, route } from '@/features/infaqlink/http'
import { parsePeriod, periodRange } from '@/features/infaqlink/period'
export const GET = route(async c => {
  const db = database(c.env), range = periodRange(parsePeriod(c.req.query('periode') ?? null))
  const [dashboard, links] = await Promise.all([db.infaqlinkDashboard(range), db.infaqlinkLinkReport(range)])
  return c.json({ dashboard, links })
})
