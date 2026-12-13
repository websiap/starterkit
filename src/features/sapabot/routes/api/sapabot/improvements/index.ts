import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [suggestions, lessons, autonomy] = await Promise.all([
    db.sapabotListSuggestions(),
    db.sapabotGetLessons(),
    db.sapabotGetAutonomy(),
  ])
  return c.json({ suggestions, lessons, autonomy })
}
