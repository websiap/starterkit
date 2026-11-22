import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { distributionInput } from '@/features/donations/contract'

// The campaign's distribution choices (INVENTORY 2.18, 2.24; PLAN phase 8 item 3): the social proof of its page and
// the shape of its donation call to action. The body is the whole allowlisted shape; the server validates again.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = distributionInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsSaveCampaignDistribution(c.get('user').id, id, input)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}
