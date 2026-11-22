import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The job queue (administrator only): the alarm core's rows as an operator sees them. `state` filters; `open`
// is the work still ahead, `settled` the finished and failed sides.
const STATES = ['open', 'pending', 'leased', 'succeeded', 'failed', 'unknown', 'cancelled', 'settled'] as const

export const GET: Handler<Env> = async (c) => {
  const raw = c.req.query('state') ?? 'open'
  const state = (STATES as readonly string[]).includes(raw) ? raw as (typeof STATES)[number] : 'open'
  const result = await database(c.env).donationsJobs(c.get('user').id, state)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
