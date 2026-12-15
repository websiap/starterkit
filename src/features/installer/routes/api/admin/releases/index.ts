import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { listAdminApps } from '../../../../releases'

// GET /api/admin/releases: every usecase in the RELEASES bucket with its versions, and what admins chose for it.
export const GET: Handler<Env> = async c => {
  return c.json({ apps: await listAdminApps(c.env.RELEASES, database(c.env)) })
}
