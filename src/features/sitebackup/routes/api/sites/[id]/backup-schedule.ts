import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** A site's backup schedule: `{ schedule: 'off' | 'daily' | 'weekly', weekday?, hour, time_zone }`. */
export const PUT: Handler<Env> = async c => {
  const id = siteId(c)
  const body = await c.req.json().catch(() => null)
  const result = id && await database(c.env).sitebackupSchedule(actorOf(c), id, body)
  if (!result) return notFound(c)
  return 'error' in result ? c.json({ error: result.error }, 400) : c.json(result)
}
