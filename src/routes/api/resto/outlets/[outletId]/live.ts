import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids } from '@/features/resto/http'
import { liveRequest, outletTag, userTag } from '@/features/resto/live'

/**
 * GET /api/resto/outlets/:outletId/live (WebSocket): change notices for one outlet. The API middleware has checked the
 * session; the Origin check stops another site from opening a socket with the user's cookie (a handshake is a GET, so
 * the middleware's write check does not cover it); the Durable Object then confirms the user may listen to this outlet.
 */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Permintaan harus berasal dari situs ini.' }, 403)
  const user = c.get('user')
  const db = database(c.env)
  if (!(await db.restoCanListen(user.id, p.outletId))) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return db.fetch(liveRequest(c.req.url, [outletTag(p.outletId), userTag(user.id)]))
}
