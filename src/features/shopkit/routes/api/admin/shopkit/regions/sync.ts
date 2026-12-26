import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/**
 * Sinkronkan: downloads the region data when its version changed. 502 when the source fails; old data stays. With
 * `?first=1` (Home, by itself) only a store without data downloads, at most once an hour.
 */
export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitSyncRegions(c.req.query('first') === '1')
  return 'error' in result ? c.json(result, 502) : c.json(result)
}
