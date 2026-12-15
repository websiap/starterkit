import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { getCachedCurated, PUBLIC_LIST_CACHE_CONTROL } from '../../../cache'

export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const items = await getCachedCurated(c.env)
  c.header('Cache-Control', PUBLIC_LIST_CACHE_CONTROL)
  return c.json({ items })
}
