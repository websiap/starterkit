import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { liveRequest, outletTag, screenTag } from '@/features/resto/live'
import { screenHash } from '@/features/resto/screen-cookie'

export const access = 'public'

/** WebSocket for a paired kiosk screen: subscribes to its outlet's live change notices. */
export const GET: Handler<Env> = async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Permintaan harus berasal dari situs ini.' }, 403)
  const db = database(c.env)
  const info = await db.restoScreenSocket(await screenHash(c))
  if (!info) return c.json({ error: 'Layar belum dipasangkan atau sudah dicabut.' }, 401)
  return db.fetch(liveRequest(c.req.url, [outletTag(info.outletId), screenTag(info.screenId)]))
}
