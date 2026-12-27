import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { backgroundRefusal } from '@/features/sapabot/agent/provider'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [items, pending, { nightlyAnalysis }, ai] = await Promise.all([
    db.sapabotListInsights(50), db.sapabotCountPendingInsights(), db.sapabotNightlySchedule(), db.sapabotAiConfig(),
  ])
  return c.json({ items, pending, nightlyAnalysis, noAi: backgroundRefusal(ai) })
}
