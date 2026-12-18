import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isBatchId, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf } from '@/features/sites/http'

/** A batch's progress per site and item; the batch page reads it every 3 seconds while it runs. */
export const GET: Handler<Env> = async c => {
  const id = c.req.param('id')
  const batch = isBatchId(id) ? await database(c.env).sitesBatch(actorOf(c), id) : null
  return batch ? c.json(batch) : c.json({ error: SITE_MESSAGES.batchNotFound }, 404)
}
