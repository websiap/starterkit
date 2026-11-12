import { database, input, reply, route } from '@/features/infaq/http'
import { PAGE_SIZE } from '@/features/infaq/filters'
export const GET = route(async c => {
  const hal = Math.min(Math.max(parseInt(c.req.query('hal') ?? '1', 10) || 1, 1), 40000)
  return c.json(await database(c.env).listAudit({ limit: PAGE_SIZE, offset: (hal - 1) * PAGE_SIZE, event: c.req.query('event')?.slice(0, 100) }))
})
