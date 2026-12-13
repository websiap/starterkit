import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const status = await database(c.env).sapabotStatus()
  return c.json(status)
}
