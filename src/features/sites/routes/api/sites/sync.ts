import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, notFound } from '@/features/sites/http'

/**
 * Sinkronkan: `{ ids: [...] }` for one or some sites, `{}` for all. Queues a sync for each enrolled site that is not
 * paused, and says how many were skipped.
 */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c) as { ids?: unknown } | null
  const ids = body?.ids
  if (ids !== undefined && (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every(id => Number.isSafeInteger(id) && id > 0)))
    return c.json({ error: 'Pilih situs yang akan disinkronkan.' }, 400)
  const result = await database(c.env).sitesSync(actorOf(c), (ids as number[] | undefined) ?? null)
  return result ? c.json(result, 202) : notFound(c)
}
