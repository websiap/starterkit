import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The team home's in-app alerts: counts and queues, no sends.
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsTeamAlerts(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
