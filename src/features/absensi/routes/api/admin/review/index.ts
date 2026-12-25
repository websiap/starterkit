import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** GET /api/admin/review: everything that waits for an admin. With `?decided=1` the newest decided punches instead. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  return c.json(c.req.query('decided') ? { requests: await db.absensiReviewDecided() } : await db.absensiReview())
}
