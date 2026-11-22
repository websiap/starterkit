import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { caller } from '@/features/mailbox/http'
import { liveUrl } from '@/features/mailbox/live'

/** The WebSocket of an open tab. The session was checked for every /api route; the id and role sent on come from it. */
export const GET: Handler<Env> = (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  const who = caller(c)
  return database(c.env).fetch(new Request(liveUrl(who.id, who.admin), { headers: { Upgrade: 'websocket' } }))
}
