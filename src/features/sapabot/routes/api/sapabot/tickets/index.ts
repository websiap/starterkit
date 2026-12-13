import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const items = await database(c.env).sapabotListTickets(c.req.query('status'))
  return c.json({ items })
}
