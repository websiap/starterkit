import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sebarayatListReciters(true)
  return c.json({ items })
}
