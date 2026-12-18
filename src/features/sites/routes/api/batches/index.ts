import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseUpdateItems, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound } from '@/features/sites/http'

/** Mulai pembaruan: `{ items: [{ site, kind, file }] }`, one job per item. 202 with the batch id and counts. */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c) as { items?: unknown } | null
  const items = parseUpdateItems(body?.items)
  if (!items) return c.json({ error: SITE_MESSAGES.noItems }, 400)
  const result = await database(c.env).sitesStartUpdates(actorOf(c), items)
  return result ? c.json(result, 202) : notFound(c)
}
