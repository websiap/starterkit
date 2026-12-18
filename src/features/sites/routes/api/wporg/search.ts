import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { SITE_MESSAGES, WPORG_SEARCH } from '@/features/sites/contract'
import { actorOf } from '@/features/sites/http'
import { searchWporg } from '@/features/sites/wporg'

/**
 * `?kind=plugin|theme&q=`: what wordpress.org's directory lists for the search (an empty `q` lists the popular ones), for
 * the Pasang plugin and Pasang tema dialogs. Administrators only, like the rest of the sites plugin; a member gets a 404.
 */
export const GET: Handler<Env> = async c => {
  if (actorOf(c).role !== 'admin') return c.json({ error: 'Tidak ditemukan.' }, 404)
  const kind = c.req.query('kind')
  const q = c.req.query('q') ?? ''
  if ((kind !== 'plugin' && kind !== 'theme') || q.length > WPORG_SEARCH.query) return c.json({ error: SITE_MESSAGES.badSearch }, 400)
  try {
    return c.json(await searchWporg(kind, q))
  } catch {
    return c.json({ error: SITE_MESSAGES.wporgDown }, 502)
  }
}
