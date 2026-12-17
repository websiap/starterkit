import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** Coba lagi: queues a check of the connection. The site's status and error show the answer once the job ran. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesCheck(actorOf(c), id)
  if (!result) return notFound(c)
  return 'error' in result ? c.json({ error: result.error }, 409) : c.json(result, 202)
}
