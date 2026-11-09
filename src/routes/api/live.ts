import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { ADMIN_TAG, liveRequest, userTag } from '@/server/live'

/**
 * GET /api/live (WebSocket): change notices for the signed-in user's merchants, and every merchant for admins.
 * The API middleware has already checked the session. The Origin check stops another site from opening a socket
 * with the user's cookie (a WebSocket handshake is a GET, so the middleware's write check does not cover it).
 */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Permintaan harus berasal dari situs ini.' }, 403)
  const user = c.get('user')
  return database(c.env).fetch(liveRequest(c.req.url, user.role === 'admin' ? [userTag(user.id), ADMIN_TAG] : [userTag(user.id)]))
}
