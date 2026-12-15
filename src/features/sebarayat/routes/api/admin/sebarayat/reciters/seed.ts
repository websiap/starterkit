import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { invalidateRecitersCache } from '@/features/sebarayat/cache'

export const POST: Handler<Env> = async (c) => {
  const inserted = await database(c.env).sebarayatSeedReciters()
  if (inserted > 0) invalidateRecitersCache()
  return c.json({ inserted })
}
