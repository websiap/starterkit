import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { campaignInput, isCampaignAction } from '@/features/donations/contract'

// One campaign: its detail, its basics, or a lifecycle action (`{ action }`).
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsCampaign(c.get('user').id, id)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}

export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = campaignInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsSaveCampaign(c.get('user').id, id, input)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}

export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const body = await jsonInput(c)
  const action = body?.action
  if (!Number.isSafeInteger(id) || id <= 0 || !isCampaignAction(action)) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsCampaignAction(c.get('user').id, id, action)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}

// A draft is deleted; a published campaign is archived instead (INVENTORY 2.4).
export const DELETE: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsDeleteCampaign(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
