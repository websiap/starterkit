import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseCleanupInput, parseCleanupQuery, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** Bersihkan, the count: what `?revisions=5&transients=1&spam=1` would delete, from the site. Nothing is deleted or logged. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const input = parseCleanupQuery(name => c.req.query(name) ?? null)
  if (id === null) return notFound(c)
  if (!input) return c.json({ error: SITE_MESSAGES.badCleanup }, 400)
  const result = await database(c.env).sitesCleanup(actorOf(c), id, input, false)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

/** Bersihkan, the run: `{ revisions, transients, spam }` as the count was asked. Answers what it deleted, and whether it was all of it. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const input = parseCleanupInput(await jsonInput(c))
  if (id === null) return notFound(c)
  if (!input) return c.json({ error: SITE_MESSAGES.badCleanup }, 400)
  const result = await database(c.env).sitesCleanup(actorOf(c), id, input, true)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
