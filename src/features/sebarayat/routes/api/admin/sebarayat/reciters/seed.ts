import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const inserted = await database(c.env).sebarayatSeedReciters()
  return c.json({ inserted })
}
