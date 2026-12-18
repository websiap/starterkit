import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound } from '@/features/sites/http'

/** The Kerentanan page: vulnerable components with their sites, components without data, and lookups still waiting. */
export const GET: Handler<Env> = async c => {
  const overview = await database(c.env).monitorVulns(actorOf(c))
  return overview ? c.json(overview) : notFound(c)
}
