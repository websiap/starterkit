import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'
import { POST_LIMITS, POST_MESSAGES } from '@/features/siteposts/contract'

/** The site's categories, from the site: at most 50 whose name holds `?search=`. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const search = (c.req.query('search') ?? '').trim()
  if (id === null) return notFound(c)
  if (search.length > POST_LIMITS.search) return c.json({ error: POST_MESSAGES.badQuery }, 400)
  const result = await database(c.env).sitepostsCategories(actorOf(c), id, search)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
