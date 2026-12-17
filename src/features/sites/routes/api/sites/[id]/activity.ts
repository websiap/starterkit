import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** The site's latest activity, newest first. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesActivity(actorOf(c), id)
  return result ? c.json(result) : notFound(c)
}
