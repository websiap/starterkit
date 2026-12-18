import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** WP Admin: a one-time login link for the site's login user, valid 60 seconds. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesLogin(actorOf(c), id)
  if (!result) return notFound(c)
  return 'url' in result ? c.json(result) : c.json(result, 409)
}
