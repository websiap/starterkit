import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/**
 * WP Admin: a one-time login link for the site's login user, valid 60 seconds. `{ post }` makes it land on the editor of that
 * post of the site: an id only, never an address.
 */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const post = (await jsonInput(c))?.post ?? null
  if (id === null) return notFound(c)
  if (post !== null && (!Number.isSafeInteger(post) || (post as number) < 1)) return c.json({ error: SITE_MESSAGES.noPost }, 400)
  const result = await database(c.env).sitesLogin(actorOf(c), id, post as number | null)
  if (!result) return notFound(c)
  return 'url' in result ? c.json(result) : c.json(result, 409)
}
