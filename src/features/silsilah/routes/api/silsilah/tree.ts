import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf } from '@/features/silsilah/http'

/** The whole tree (without notes), cached by the client under its revision: `If-None-Match` answers 304. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const actor = actorOf(c)
  const etag = `"${await db.silsilahTreeTag(actor)}"`
  c.header('Cache-Control', 'private, no-cache')
  c.header('ETag', etag)
  if (c.req.header('If-None-Match') === etag) return c.body(null, 304)
  return c.json(await db.silsilahTree(actor))
}
