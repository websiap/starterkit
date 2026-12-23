import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, notFound, siteId } from '@/features/sites/http'
import { parsePostChange, parsePostsQuery } from '@/features/siteposts/contract'

/** Pos & halaman: a page of the site's posts, from the site (`?type=&status=&category=&search=&page=`). */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const query = parsePostsQuery(name => c.req.query(name) ?? null)
  if (id === null) return notFound(c)
  if ('error' in query) return c.json(query, 400)
  const result = await database(c.env).sitepostsList(actorOf(c), id, query)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

/**
 * Changes posts: `{ op, items: [{ id, rev, title }], ... }` (`PostChange`). Answers `{ results }`, one per post: a post the site
 * refused does not stop the others. `{ error }` (409) when the whole command failed or its outcome is not known.
 */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const change = parsePostChange(await jsonInput(c))
  if (id === null) return notFound(c)
  if ('error' in change) return c.json(change, 400)
  const result = await database(c.env).sitepostsChange(actorOf(c), id, change)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
