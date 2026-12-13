import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const data = await database(c.env).sebarayatSummary()
  return c.json(data)
}
