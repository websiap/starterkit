import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { invalidateCuratedCache } from '@/features/sebarayat/cache'

export const POST: Handler<Env> = async (c) => {
  const inserted = await database(c.env).sebarayatSeedCurated()
  if (inserted > 0) invalidateCuratedCache()
  return c.json({ inserted })
}
