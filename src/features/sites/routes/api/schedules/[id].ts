import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseScheduleInput, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, routeId, scheduleNotFound } from '@/features/sites/http'

/** Ubah jadwal: the whole schedule again, as the dialog sends it (pausing one sends it with `enabled: false`). */
export const PUT: Handler<Env> = async c => {
  const id = routeId(c)
  const input = parseScheduleInput(await jsonInput(c))
  if (!input) return c.json({ error: SITE_MESSAGES.badSchedule }, 400)
  const result = id === null ? null : await database(c.env).sitesScheduleChange(actorOf(c), id, input)
  if (!result) return scheduleNotFound(c)
  return 'id' in result ? c.json(result) : c.json(result, 400)
}

/** Hapus jadwal. What it already queued goes on. */
export const DELETE: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).sitesScheduleRemove(actorOf(c), id)
  return result ? c.json(result) : scheduleNotFound(c)
}
