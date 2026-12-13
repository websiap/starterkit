import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  await db.sapabotEnsureJobs()
  const [suggestions, lessons, autonomy, schedule] = await Promise.all([
    db.sapabotListSuggestions(),
    db.sapabotGetLessons(),
    db.sapabotGetAutonomy(),
    db.sapabotNightlySchedule(),
  ])
  return c.json({
    suggestions,
    lessons,
    autonomy,
    nightlyHourWib: schedule.nightlyHourWib,
    nextNightlyAt: schedule.nextNightlyAt,
  })
}
