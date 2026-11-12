import { database, input, reply, route } from '@/features/infaq/http'
import { parsePeriod, periodRange } from '@/features/infaq/period'
export const GET = route(async c => c.json(await database(c.env).dashboard(periodRange(parsePeriod(c.req.query('periode') ?? null)))))
