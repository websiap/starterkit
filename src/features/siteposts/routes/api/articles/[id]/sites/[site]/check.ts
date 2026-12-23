import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** Periksa lagi: asks the site whether the post of an uncertain send exists. Answers `{ status, message }`. */
export const POST: Handler<Env> = async c => {
  const id = routeId(c), site = routeId(c, 'site')
  const result = id === null || site === null ? null : await database(c.env).sitepostsCheck(actorOf(c), id, site)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
