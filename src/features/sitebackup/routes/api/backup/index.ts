import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound } from '@/features/sites/http'

/** The Backup situs page: where backups go and how much they use. */
export const GET: Handler<Env> = async c => {
  const overview = await database(c.env).sitebackupOverview(actorOf(c))
  return overview ? c.json(overview) : notFound(c)
}
