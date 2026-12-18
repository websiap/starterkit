import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseMaintenance, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/**
 * Mode pemeliharaan: `{ on, title, message }` turns the site's maintenance mode on or off with the words visitors see. Answers the
 * switch as the site keeps it; 409 with the site's own words when it could not be done.
 */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const input = parseMaintenance(await jsonInput(c))
  if (id === null) return notFound(c)
  if (!input) return c.json({ error: SITE_MESSAGES.badMaintenance }, 400)
  const result = await database(c.env).sitesMaintenance(actorOf(c), id, input)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
