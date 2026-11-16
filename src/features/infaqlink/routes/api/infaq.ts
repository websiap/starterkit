import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [brand, gate] = await Promise.all([db.infaqlinkBrand(), db.infaqlinkGateSettings()])
  return c.json({ brand, gate })
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
