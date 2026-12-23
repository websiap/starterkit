import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** Every site for the send dialog, with why one cannot be chosen. No site is called. */
export const GET: Handler<Env> = async c => {
  const id = routeId(c)
  const targets = id === null ? null : await database(c.env).sitepostsSendTargets(actorOf(c), id)
  return targets ? c.json(targets) : articleNotFound(c)
}
