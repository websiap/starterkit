import { database, input, reply, route } from '@/features/infaqlink/http'
import { parsePeriod, periodRange } from '@/features/infaqlink/period'
export const GET = route(async c => c.json(await database(c.env).infaqlinkDashboard(periodRange(parsePeriod(c.req.query('periode') ?? null)))))
