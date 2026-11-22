import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { campaignCsInput } from '@/features/donations/contract'

// The campaign's weighted CS team: the list with who is still eligible, and assigning, re-weighting or removing one.
export const GET: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const team = await database(c.env).donationsCampaignCs(c.get('user').id, id)
  if ('error' in team) return c.json({ error: team.error }, team.status)
  return c.json(team)
}

export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const body = await jsonInput(c)
  const targetId = body?.userId
  const input = campaignCsInput(body === null ? null : { weight: body?.weight })
  if (!Number.isSafeInteger(id) || id <= 0 || typeof targetId !== 'number' || !Number.isSafeInteger(targetId) || targetId <= 0 || !input) {
    return c.json({ error: 'Input tidak valid.' }, 400)
  }
  const team = await database(c.env).donationsSetCampaignCs(c.get('user').id, id, targetId, input.weight)
  if ('error' in team) return c.json({ error: team.error }, team.status)
  return c.json(team)
}
