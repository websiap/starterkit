import type { Handler } from 'hono'
import { sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Live-update WebSocket endpoint: same origin only; Durable Object checks active session. */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.json({ error: 'Gunakan koneksi WebSocket.' }, 426)
  }
  if (c.req.header('Origin') !== new URL(c.req.url).origin) {
    return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  }
  return database(c.env).fetch(
    new Request(c.req.url, {
      headers: {
        Upgrade: 'websocket',
        'X-Session-Token': sessionToken(c) ?? '',
      },
    }),
  )
}
