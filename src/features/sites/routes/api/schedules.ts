import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseScheduleInput, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, scheduleNotFound } from '@/features/sites/http'

/** Every schedule (the Jadwal page). */
export const GET: Handler<Env> = async c => c.json(await database(c.env).sitesSchedules(actorOf(c)))

/** Tambah jadwal: a name, one site or one tag, a weekday and an hour in a time zone, and what it updates (SPEC section 10). */
export const POST: Handler<Env> = async c => {
  const input = parseScheduleInput(await jsonInput(c))
  if (!input) return c.json({ error: SITE_MESSAGES.badSchedule }, 400)
  const result = await database(c.env).sitesScheduleCreate(actorOf(c), input)
  if (!result) return scheduleNotFound(c)
  return 'id' in result ? c.json(result, 201) : c.json(result, 400)
}
