import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** The authors of one site and the choices the dialog starts from (`SendOptions`), read from the site. */
export const GET: Handler<Env> = async c => {
  const id = routeId(c), site = routeId(c, 'site')
  const options = id === null || site === null ? null : await database(c.env).sitepostsSendOptions(actorOf(c), id, site)
  if (!options) return articleNotFound(c)
  return 'error' in options ? c.json(options, 409) : c.json(options)
}
