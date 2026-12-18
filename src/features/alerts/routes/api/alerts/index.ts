import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound } from '@/features/sites/http'

/** The Peringatan page: channels set up, kinds turned on, and the latest alerts with how each was delivered. */
export const GET: Handler<Env> = async c => {
  const overview = await database(c.env).alertsOverview(actorOf(c))
  return overview ? c.json(overview) : notFound(c)
}
