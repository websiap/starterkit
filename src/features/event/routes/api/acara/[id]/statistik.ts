import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { isEventPeriod } from '@/features/event/contract'
import { eventMissing, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** The event's KPIs, sales chart, and latest orders for `periode` (default the whole event); `tanggal` narrows to one date. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const period = c.req.query('periode')
  const date = c.req.query('tanggal')
  const dateId = date && /^[1-9]\d{0,15}$/.test(date) ? Number(date) : null
  const stats = await database(c.env).eventStats(id, isEventPeriod(period) ? period : 'semua', dateId)
  return stats ? c.json(stats) : eventMissing(c)
}
