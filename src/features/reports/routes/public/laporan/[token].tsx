import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { reportPath } from '@/features/reports/contract'

/** Links emailed before the page moved to `/reports/:token` keep working. The token is not checked here: the new page does it. */
export const GET: Handler<Env> = c => {
  c.header('Referrer-Policy', 'no-referrer')
  return c.redirect(reportPath(encodeURIComponent(c.req.param('token') ?? '')), 301)
}
