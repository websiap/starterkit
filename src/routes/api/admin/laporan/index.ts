import { database, input, reply, route } from '@/features/infaq/http'
import { parsePeriod, periodRange } from '@/features/infaq/period'
export const GET = route(async c => {
  const db = database(c.env), range = periodRange(parsePeriod(c.req.query('periode') ?? null))
  const [dashboard, links] = await Promise.all([db.dashboard(range), db.linkReport(range)])
  return c.json({ dashboard, links })
})
