import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isCfId } from '@/features/cf/contract'
import { database } from '@/server/db'

/** POST /api/admin/cfanalytics/:account/refresh: reads live usage from Cloudflare GraphQL and updates the snapshot. */
export const POST: Handler<Env> = async (c) => {
  const account = c.req.param('account')
  if (!isCfId(account)) return c.json({ error: 'Akun tidak valid.' }, 400)
  const result = await database(c.env).cfanalyticsRefresh(account)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  return c.json({ account_id: result.account_id, fetched_at: result.fetched_at, max_share: result.max_share, report: result.report })
}
