import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { trackingInput } from '@/features/donations/contract'

// The campaign's tracking override (INVENTORY 2.17; PLAN phase 8 item 4): its own pixel ids or "follow the institution".
// The body is the whole allowlisted shape; the server checks each id's form again, so nothing but an id can be stored.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = trackingInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsSaveCampaignTracking(c.get('user').id, id, input)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}
