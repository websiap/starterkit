import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { ApplicationStatus } from '@/features/shopkit/reseller-signup'
import { database } from '@/server/db'

const STATUSES: ApplicationStatus[] = ['pending', 'approved', 'rejected']

/** Pendaftaran Reseller of one status (`?status=`, default waiting), with counts per status. */
export const GET: Handler<Env> = async (c) => {
  const asked = c.req.query('status') as ApplicationStatus
  return c.json(await database(c.env).shopkitResellerApplications(STATUSES.includes(asked) ? asked : 'pending'))
}
