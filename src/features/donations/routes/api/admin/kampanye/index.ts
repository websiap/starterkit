import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The administrator's campaign list.
export const GET: Handler<Env> = async (c) => {
  const page = await database(c.env).donationsCampaigns(c.get('user').id, new URL(c.req.url).search)
  if ('error' in page) return c.json({ error: page.error }, page.status)
  return c.json(page)
}

// Creates a draft campaign: `{ title, categoryId, currency, copyFrom? }`.
export const POST: Handler<Env> = async (c) => {
  const campaign = await database(c.env).donationsCreateCampaign(c.get('user').id, await c.req.json().catch(() => null))
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}
