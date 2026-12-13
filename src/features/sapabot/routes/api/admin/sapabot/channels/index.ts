import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const summary = await database(c.env).sapabotChannelsSummary()
  return c.json(summary)
}
