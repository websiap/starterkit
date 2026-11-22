import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'

/** The campaign's follow-up switch (INVENTORY 2.21): `{ followup: true | false }`. Off, the daily scan creates
 *  no reminder tasks for this campaign's donations. */
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const body = await jsonInput(c)
  const enabled = (body as Record<string, unknown> | null)?.followup
  if (typeof enabled !== 'boolean') return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsCampaignFollowup(c.get('user').id, id, enabled)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
