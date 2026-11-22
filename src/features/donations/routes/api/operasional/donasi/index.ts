import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The staff donation queue (DESIGN §4.5). `status` is `open` (still waiting, the default), or one exact status.
const STATUSES = ['open', 'pending', 'expired', 'paid', 'reversed'] as const

export const GET: Handler<Env> = async (c) => {
  const raw = c.req.query('status') ?? 'open'
  const status = (STATUSES as readonly string[]).includes(raw) ? raw as (typeof STATUSES)[number] : 'open'
  const result = await database(c.env).donationsStaffDonations(c.get('user').id, status)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ donations: result })
}
