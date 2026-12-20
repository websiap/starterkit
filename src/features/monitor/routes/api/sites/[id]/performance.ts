import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, notFound, siteId } from '@/features/sites/http'
import { PERF_MESSAGES } from '@/features/monitor/contract'

/** Periksa sekarang: PageSpeed for mobile and desktop, awaited (up to a minute). 400 without an API key (TC-35). */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).monitorPerformanceRun(actorOf(c), id)
  if (!result) return notFound(c)
  return 'error' in result ? c.json(result, 400) : c.json(result)
}

/** `{ weekly }`: the site's weekly check on or off. */
export const PUT: Handler<Env> = async c => {
  const id = siteId(c)
  if (id === null) return notFound(c)
  const body = await jsonInput(c) as Record<string, unknown> | null
  if (typeof body?.weekly !== 'boolean') return c.json({ error: PERF_MESSAGES.badWeekly }, 400)
  const panel = await database(c.env).monitorPerformanceWeekly(actorOf(c), id, body.weekly)
  if (!panel) return notFound(c)
  return 'error' in panel ? c.json(panel, 400) : c.json(panel)
}
