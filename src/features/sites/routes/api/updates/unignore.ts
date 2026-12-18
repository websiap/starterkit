import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseIgnoreItems, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound } from '@/features/sites/http'

/**
 * Batal abaikan: `{ items: [{ site, kind, file, version }] }` shows each version again. An ignore set for every site ends
 * for every site. 200 with the counts; 409 when none of the items was ignored.
 */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c) as { items?: unknown } | null
  const items = parseIgnoreItems(body?.items)
  if (!items) return c.json({ error: SITE_MESSAGES.badIgnore }, 400)
  const result = await database(c.env).sitesUnignore(actorOf(c), items)
  if (!result) return notFound(c)
  return result.done ? c.json(result) : c.json({ error: SITE_MESSAGES.notIgnoredNow }, 409)
}
