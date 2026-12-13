import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { DEFAULT_DAILY_CAMPAIGN_CAP } from '@/features/sapabot/campaigns'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [segments, sentLast24h, recent] = await Promise.all([
    db.sapabotListSegments(),
    db.sapabotCountCampaignSends24h(),
    db.sapabotRecentCampaigns(30),
  ])
  return c.json({ segments, sentLast24h, dailyCap: DEFAULT_DAILY_CAMPAIGN_CAP, recent })
}
