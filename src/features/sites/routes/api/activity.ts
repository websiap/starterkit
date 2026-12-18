import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseActivityFilter } from '@/features/sites/contract'
import { actorOf, notFound } from '@/features/sites/http'

/** The Aktivitas page: `?site=&action=&from=&to=&before=`, 100 entries a page, newest first. */
export const GET: Handler<Env> = async c => {
  const filter = parseActivityFilter(name => c.req.query(name) ?? null)
  if (!filter) return c.json({ error: 'Filter aktivitas tidak valid.' }, 400)
  const page = await database(c.env).sitesAllActivity(actorOf(c), filter)
  return page ? c.json(page) : notFound(c)
}
