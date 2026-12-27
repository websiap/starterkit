import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { noAiMessage, resolvePrimaryEndpoint } from '@/features/sapabot/agent/provider'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  await db.sapabotEnsureJobs()
  const [suggestions, lessons, autonomy, schedule, ai] = await Promise.all([
    db.sapabotListSuggestions(),
    db.sapabotGetLessons(),
    db.sapabotGetAutonomy(),
    db.sapabotNightlySchedule(),
    db.sapabotAiConfig(),
  ])
  return c.json({
    suggestions,
    lessons,
    autonomy,
    ...schedule,
    /** Why an analysis cannot run now, or null. */
    noAi: resolvePrimaryEndpoint(ai, 'fast') ? null : noAiMessage(ai),
  })
}
