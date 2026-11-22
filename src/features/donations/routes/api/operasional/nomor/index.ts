import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The queue CS works from: every code still waiting for its message at the organization's WhatsApp.
export const GET: Handler<Env> = async (c) => {
  const codes = await database(c.env).donationsListCodes(c.get('user').id)
  if ('error' in codes) return c.json({ error: codes.error }, codes.status)
  return c.json({ codes })
}
