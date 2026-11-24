import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** A WebSocket the page keeps open: it hears `{ type: 'changed', revision }` after every write. The session was checked before this runs. */
export const GET: Handler<Env> = (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'Butuh koneksi WebSocket.' }, 426)
  return database(c.env).fetch(c.req.raw)
}
