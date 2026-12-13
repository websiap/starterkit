// Authenticated WebSocket endpoint for live execution notifications (`/api/flowkit/ws`).
import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { LIVE_USER_HEADER } from '@/features/flowkit/live'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Membutuhkan koneksi WebSocket.' }, 426)
  }
  const headers = new Headers(c.req.raw.headers)
  headers.set(LIVE_USER_HEADER, String(user.id))
  const upgradeReq = new Request(c.req.url, { headers })
  return database(c.env).fetch(upgradeReq)
}
