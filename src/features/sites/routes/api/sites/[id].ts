import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const site = id === null ? null : await database(c.env).sitesGet(actorOf(c), id)
  return site ? c.json(site) : notFound(c)
}

/** Hapus situs: the connector is told to forget its key when it can be reached; the site is removed either way. */
export const DELETE: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesRemove(actorOf(c), id)
  return result ? c.json(result) : notFound(c)
}
