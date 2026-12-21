import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseUpdateItems, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound } from '@/features/sites/http'

/**
 * Mulai pembaruan with "Backup dulu": the body of `POST /api/batches`. 202 with the batch id, the counts, and `refused`
 * (sites whose backup could not start, so their updates were not queued); 409 when nothing could be queued.
 */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c) as { items?: unknown } | null
  const items = parseUpdateItems(body?.items)
  if (!items) return c.json({ error: SITE_MESSAGES.noItems }, 400)
  const result = await database(c.env).sitebackupStartUpdates(actorOf(c), items)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result, 202)
}
