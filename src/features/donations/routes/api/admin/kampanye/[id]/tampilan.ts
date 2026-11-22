import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { pageOptionsInput } from '@/features/donations/contract'

// The campaign's page options (INVENTORY 2.25): how its public page arranges its sections, and whether a long story
// is cut with a "Baca selengkapnya" expander. Null follows the institution-wide defaults.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = pageOptionsInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const campaign = await database(c.env).donationsSavePageOptions(c.get('user').id, id, input)
  if ('error' in campaign) return c.json({ error: campaign.error }, campaign.status)
  return c.json({ campaign })
}
