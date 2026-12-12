import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { screenHash } from '@/features/mizwala/screen-cookie'

export const access = 'public'

/** The screen's socket: "changed" when content changes; closed with 4001 when the screen is revoked. */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  return database(c.env).fetch(new Request(c.req.url, { headers: { Upgrade: 'websocket', 'X-Screen-Hash': await screenHash(c) } }))
}
