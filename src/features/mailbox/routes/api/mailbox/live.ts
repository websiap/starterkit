import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { LIVE_URL } from '@/features/mailbox/live'

/** The WebSocket of an open tab. The session was checked for every /api route. */
export const GET: Handler<Env> = (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  return database(c.env).fetch(new Request(LIVE_URL, { headers: { Upgrade: 'websocket' } }))
}
