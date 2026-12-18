import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, notFound, siteId } from '@/features/sites/http'
import { parseMonitorInput } from '@/features/monitor/contract'

/** The site page's Pemantauan tab: settings, the last check, uptime over 7 and 30 days, and recent incidents. */
export const GET: Handler<Env> = async c => {
  const id = siteId(c)
  const panel = id === null ? null : await database(c.env).monitorPanel(actorOf(c), id)
  return panel ? c.json(panel) : notFound(c)
}

/** `{ interval, keyword }`: minutes between checks (5, 15, 30, 60, or 0 for off) and a word the home page must contain. */
export const PUT: Handler<Env> = async c => {
  const id = siteId(c)
  if (id === null) return notFound(c)
  const input = parseMonitorInput(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const panel = await database(c.env).monitorSet(actorOf(c), id, input)
  return panel ? c.json(panel) : notFound(c)
}
