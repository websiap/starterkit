import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Sinkronkan: downloads the region data when its version changed. 502 when the source fails; old data stays. */
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitSyncRegions()
  return 'error' in result ? c.json(result, 502) : c.json(result)
}
