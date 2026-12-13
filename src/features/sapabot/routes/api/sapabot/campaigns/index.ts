import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [segments, sentLast24h, dailyCap, recent] = await Promise.all([
    db.sapabotListSegments(),
    db.sapabotCountCampaignSends24h(),
    db.sapabotDailyCampaignCap(),
    db.sapabotRecentCampaigns(30),
  ])
  return c.json({ segments, sentLast24h, dailyCap, recent })
}
