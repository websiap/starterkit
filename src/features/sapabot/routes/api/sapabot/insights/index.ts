import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [items, pending, { nightlyAnalysis }] = await Promise.all([db.sapabotListInsights(50), db.sapabotCountPendingInsights(), db.sapabotNightlySchedule()])
  return c.json({ items, pending, nightlyAnalysis })
}
