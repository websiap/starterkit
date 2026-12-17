import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** The last sync's snapshot (null before the first): versions, plugins, themes, updates, administrators. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesSnapshot(actorOf(c), id)
  return result ? c.json(result) : notFound(c)
}
